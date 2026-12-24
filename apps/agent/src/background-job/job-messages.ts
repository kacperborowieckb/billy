import { and, asc, eq, gt, isNotNull, lte, or, sql } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { approvalRequestOf } from "../approval/approval-request.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import {
  draftApprovalOf,
  PendingApprovals,
} from "../approval/pending-approvals.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import {
  appChannelName,
  appConversationId,
} from "../channels/app/mobile-channel.ts";
import {
  isSettledOffer,
  jobStopOfferOf,
  keepGoingOfferOf,
  textWithUndoneLines,
  watchStopOfferOf,
} from "../channels/undo-offer.ts";
import type { ShownUndoOffer } from "../channels/undo-offer.ts";
import { inTranscriptTurn } from "../display-transcript/display-transcript.ts";
import { readFileToolName } from "../file/file-tool-names.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { inPrimaryChannel } from "../personal-agent/channel-of-event.ts";
import { Conversation } from "../personal-agent/conversation.ts";
import { ownerChat } from "../personal-agent/owner-chat.ts";
import { quietUntil } from "../personal-agent/remind-due-approvals.ts";
import {
  shownOfferOf,
  showWhenSettled,
} from "../personal-agent/settled-offers.ts";
import { UndoMessages } from "../receipt/undo-messages.ts";
import { undoOffersOf } from "../receipt/undo-offers-of.ts";
import { Schedules } from "../schedule/schedules.ts";
import { localTimeOf } from "../time/local-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { backgroundJobMessages } from "./background-job-schema.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import { outsideHeldJobsIn } from "./held-job-messages.ts";
import { jobRetryMinutes } from "./job-alarm.ts";
import { isTextItem } from "./job-message-items.ts";
import type { JobMessageItem } from "./job-message-items.ts";
import { decodeJobReceipt } from "./job-receipt.ts";
import { sendJobPictures } from "./send-job-pictures.ts";

const retryInterval = { minutes: jobRetryMinutes } as const;

type Database = AgentStorage["Service"]["database"];

type JobMessageRow = typeof backgroundJobMessages.$inferSelect;

type MessageBehavior = Pick<BehaviorConfig, "defaultTimeZone" | "quietHours">;

const resultFileLineOf = (fileId: string) =>
  `[The full result is the File ${fileId}. Read it with ${readFileToolName}.]`;

export const untrustedResultStubOf = (fileId: string) =>
  `[Result of a Background Job that read Untrusted Content, removed from the history. The full result is the File ${fileId}. Read it with ${readFileToolName} when the Owner asks about it.]`;

const writeBackBodyOf = ({ text, trustLevel, fileId }: JobMessageRow) => {
  if (fileId === null) {
    return text;
  }
  return trustLevel === "untrusted"
    ? untrustedResultStubOf(fileId)
    : `${text}\n${resultFileLineOf(fileId)}`;
};

const writeBackText = (message: JobMessageRow, localTime: string) =>
  `[Background Job, ${localTime}] ${writeBackBodyOf(message)}`;

const claim = (
  database: Database,
  { messageId, state, sendAt }: JobMessageRow,
  now: DateTime.Utc
) =>
  database
    .update(backgroundJobMessages)
    .set({
      state: "sending",
      sendAt: DateTime.formatIso(DateTime.add(now, retryInterval)),
    })
    .where(
      and(
        eq(backgroundJobMessages.messageId, messageId),
        eq(backgroundJobMessages.state, state),
        eq(backgroundJobMessages.sendAt, sendAt)
      )
    )
    .returning({ messageId: backgroundJobMessages.messageId })
    .pipe(Effect.map((rows) => rows.length > 0));

const sendAgainLater = Effect.fnUntraced(function* sendAgainLater(
  database: Database,
  { messageId }: JobMessageRow,
  now: DateTime.Utc
) {
  yield* database
    .update(backgroundJobMessages)
    .set({
      state: "waiting",
      sendAt: DateTime.formatIso(DateTime.add(now, retryInterval)),
    })
    .where(eq(backgroundJobMessages.messageId, messageId));
});

type OwnerChat = NonNullable<Effect.Success<typeof ownerChat>>;

const draftsToSend = Effect.fnUntraced(function* draftsToSend(
  approvalsEventId: string | null
) {
  if (approvalsEventId === null) {
    return [];
  }
  const approvals = yield* (yield* PendingApprovals).forTurn(approvalsEventId);
  return approvals.filter(({ state }) => state === "draft");
});

const approvalRequestOfRow = (approval: PendingApproval) =>
  approvalRequestOf(draftApprovalOf(approval));

interface OffersMessage {
  readonly messageId: string;
  readonly text: string;
  readonly offers: readonly ShownUndoOffer[];
}

const offersDeliveryOf = Effect.fnUntraced(function* offersDeliveryOf(
  { channel, conversationId }: OwnerChat,
  { messageId, text, offers }: OffersMessage
) {
  const sent = yield* channel.send({
    conversationId,
    text,
    ...(offers.length === 0 ? {} : { undoOffers: offers }),
  });
  if (sent._tag !== "Confirmed") {
    return sent;
  }
  const undoMessages = yield* UndoMessages;
  return {
    _tag: "Confirmed",
    recordSent:
      sent.undoMessages === undefined
        ? Effect.void
        : undoMessages
            .record({
              eventId: messageId,
              conversationIdOf: (name) =>
                name === appChannelName ? appConversationId : conversationId,
              messages: sent.undoMessages,
              text,
              offers,
            })
            .pipe(
              Effect.andThen(
                Effect.forEach(
                  offers.filter((offer) => !isSettledOffer(offer)),
                  ({ receiptItemId }) => showWhenSettled(receiptItemId),
                  { discard: true }
                )
              )
            ),
  } as const;
});

const keepGoingDeliveryOf = (chat: OwnerChat, message: JobMessageRow) =>
  offersDeliveryOf(chat, {
    messageId: message.messageId,
    text: message.text,
    offers: [keepGoingOfferOf(message.jobId), jobStopOfferOf(message.jobId)],
  });

const receiptDeliveryOf = Effect.fnUntraced(function* receiptDeliveryOf(
  chat: OwnerChat,
  message: JobMessageRow
) {
  const jobReceipt = decodeJobReceipt(message.receipt);
  const offers = Option.isNone(jobReceipt)
    ? []
    : yield* Effect.forEach(
        yield* undoOffersOf(
          jobReceipt.value.eventId,
          Option.some(jobReceipt.value.receipt)
        ),
        shownOfferOf
      );
  return yield* offersDeliveryOf(chat, {
    messageId: message.messageId,
    text: textWithUndoneLines(message.text, offers),
    offers,
  });
});

const watchStopOffersOfJob = Effect.fnUntraced(function* watchStopOffersOfJob(
  jobId: string
) {
  const job = yield* (yield* BackgroundJobs).byId(jobId);
  const triggerId = Option.flatMapNullishOr(
    Option.filter(job, ({ origin }) => origin === "trigger"),
    ({ subjectId }) => subjectId
  );
  return yield* Effect.forEach(
    Option.toArray(triggerId).map(watchStopOfferOf),
    shownOfferOf
  );
});

const deliveryOf = Effect.fnUntraced(function* deliveryOf(
  chat: OwnerChat,
  message: JobMessageRow
) {
  if (message.kind === "keep_going") {
    return yield* keepGoingDeliveryOf(chat, message);
  }
  if (message.kind === "receipt") {
    return yield* receiptDeliveryOf(chat, message);
  }
  const { channel, conversationId } = chat;
  const { text, approvalsEventId } = message;
  const [first, ...others] = yield* draftsToSend(approvalsEventId);
  if (approvalsEventId === null || first === undefined) {
    return yield* offersDeliveryOf(chat, {
      messageId: message.messageId,
      text,
      offers: yield* watchStopOffersOfJob(message.jobId),
    });
  }
  const pendingApprovals = yield* PendingApprovals;
  const sent = yield* channel.sendWithApprovals({
    conversationId,
    text,
    approvals: [
      approvalRequestOfRow(first),
      ...others.map(approvalRequestOfRow),
    ],
  });
  return sent._tag === "Confirmed"
    ? ({
        _tag: "Confirmed",
        recordSent: pendingApprovals.openDrafts({
          turnEventId: approvalsEventId,
          channel: channel.name,
          approvalMessages: sent.approvalMessages,
          copy: sent.copy,
        }),
      } as const)
    : sent;
});

const itemsOf = ({ items, text }: JobMessageRow): readonly JobMessageItem[] =>
  items ?? [{ text }];

const itemDeliveryOf = Effect.fnUntraced(function* itemDeliveryOf(
  chat: OwnerChat,
  message: JobMessageRow,
  index: number
) {
  const items = itemsOf(message);
  const item = items[index];
  if (item !== undefined && isTextItem(item)) {
    if (index === items.findLastIndex(isTextItem)) {
      return yield* deliveryOf(chat, { ...message, text: item.text });
    }
    return yield* offersDeliveryOf(chat, {
      messageId: message.messageId,
      text: item.text,
      offers: [],
    });
  }
  const sent = yield* sendJobPictures(chat, item?.pictures ?? []);
  return sent._tag === "Confirmed"
    ? ({ _tag: "Confirmed", recordSent: Effect.void } as const)
    : sent;
});

const recordItemSent = (
  database: Database,
  message: JobMessageRow,
  itemsSent: number
) =>
  itemsSent === itemsOf(message).length
    ? database
        .delete(backgroundJobMessages)
        .where(eq(backgroundJobMessages.messageId, message.messageId))
    : database
        .update(backgroundJobMessages)
        .set({ itemsSent })
        .where(eq(backgroundJobMessages.messageId, message.messageId));

const isStillQueued = (database: Database, { messageId }: JobMessageRow) =>
  database
    .select({ messageId: backgroundJobMessages.messageId })
    .from(backgroundJobMessages)
    .where(eq(backgroundJobMessages.messageId, messageId))
    .pipe(Effect.map((rows) => rows.length > 0));

const sendJobMessage = Effect.fnUntraced(function* sendJobMessage(
  message: JobMessageRow,
  localTime: string,
  now: DateTime.Utc
) {
  const { database } = yield* AgentStorage;
  if (!(yield* claim(database, message, now))) {
    return;
  }
  if (message.approvalsEventId !== null) {
    yield* (yield* Schedules).rearmWithoutFailing;
  }
  const chat = yield* ownerChat;
  if (chat === undefined) {
    yield* sendAgainLater(database, message, now);
    return;
  }
  const conversation = yield* Conversation;
  const writeBack = conversation.append({
    eventId: message.messageId,
    rows: [
      {
        kind: "write_back",
        message: {
          role: "assistant",
          content: writeBackText(message, localTime),
        },
        trustLevel: message.trustLevel,
        sourceConnections: [],
      },
    ],
  });
  const { length } = itemsOf(message);
  for (let index = message.itemsSent; index < length; index += 1) {
    if (!(yield* isStillQueued(database, message))) {
      return;
    }
    const delivery = yield* itemDeliveryOf(chat, message, index).pipe(
      inTranscriptTurn(message.messageId)
    );
    if (delivery._tag !== "Confirmed") {
      yield* Effect.logWarning("A Background Job message was not sent", {
        jobId: message.jobId,
        reason: delivery.reason,
      });
      yield* sendAgainLater(database, message, now);
      return;
    }
    yield* database.transaction(() =>
      (index === 0 ? Effect.asVoid(writeBack) : Effect.void).pipe(
        Effect.andThen(delivery.recordSent),
        Effect.andThen(recordItemSent(database, message, index + 1))
      )
    );
  }
});

const localTimeText = (
  now: DateTime.Utc,
  timeZone: Option.Option<DateTime.TimeZone>
) =>
  Option.match(timeZone, {
    onNone: () => `${DateTime.formatIso(now)} UTC`,
    onSome: (zone) => localTimeOf(now, zone),
  });

const dueMessagesAt = (now: DateTime.Utc) =>
  and(
    or(
      eq(backgroundJobMessages.state, "waiting"),
      and(
        eq(backgroundJobMessages.state, "sending"),
        or(
          isNotNull(backgroundJobMessages.approvalsEventId),
          gt(backgroundJobMessages.itemsSent, 0)
        )
      )
    ),
    lte(backgroundJobMessages.sendAt, DateTime.formatIso(now))
  );

export const sendDueJobMessages = Effect.fnUntraced(
  function* sendDueJobMessages(behavior: MessageBehavior) {
    const { database } = yield* AgentStorage;
    const now = yield* DateTime.now;
    const dueNow = and(dueMessagesAt(now), yield* outsideHeldJobsIn(database));
    const due = yield* database
      .select()
      .from(backgroundJobMessages)
      .where(dueNow)
      .orderBy(asc(backgroundJobMessages.sendAt), sql`rowid`);
    if (due.length === 0) {
      return;
    }
    const timeZone = yield* ownerTimeZone(behavior);
    const quietEnd = yield* quietUntil(behavior, timeZone, now);
    if (Option.isSome(quietEnd)) {
      yield* database
        .update(backgroundJobMessages)
        .set({ sendAt: DateTime.formatIso(quietEnd.value) })
        .where(dueNow);
      return;
    }
    const localTime = localTimeText(now, timeZone);
    for (const message of due) {
      yield* sendJobMessage(message, localTime, now).pipe(inPrimaryChannel);
    }
  },
  (send) =>
    BackgroundJobs.pipe(
      Effect.flatMap(({ inSendingTurn }) => inSendingTurn(send))
    )
);
