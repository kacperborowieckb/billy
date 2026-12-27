import { and, asc, eq, gt, isNotNull, lte, or, sql } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { approvalRequestOf } from "../approval/approval-request.ts";
import type { PendingApproval } from "../approval/pending-approval.ts";
import {
  draftApprovalOf,
  PendingApprovals,
} from "../approval/pending-approvals.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { sendPageCardOf } from "../billy-page/send-page-cards.ts";
import {
  appChannelName,
  appConversationId,
} from "../channels/app/mobile-channel.ts";
import {
  isSettledOffer,
  jobStopOfferOf,
  keepGoingOfferOf,
  textWithUndoneLines,
} from "../channels/undo-offer.ts";
import type { ShownUndoOffer } from "../channels/undo-offer.ts";
import { inTranscriptTurn } from "../display-transcript/display-transcript.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { inPrimaryChannel } from "../personal-agent/channel-of-event.ts";
import { Conversation } from "../personal-agent/conversation.ts";
import { ownerChat } from "../personal-agent/owner-chat.ts";
import { receiptRowOf } from "../personal-agent/receipt-row.ts";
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
import { forgetToldJobChanges } from "./job-change-rows.ts";
import { isTextItem } from "./job-message-items.ts";
import {
  claimJobMessage,
  isStillQueued,
  recordItemSent,
  sendAgainLater,
} from "./job-message-state.ts";
import {
  itemsOf,
  textItemIndexOf,
  textWithJobChanges,
  withTextForChanges,
  writeBackText,
} from "./job-message-text.ts";
import type { JobMessageRow } from "./job-message-text.ts";
import { decodeJobReceipt } from "./job-receipt.ts";
import { sendJobPictures } from "./send-job-pictures.ts";
import { takeJobChangesFor } from "./untold-job-changes.ts";
import type { UntoldJobChanges } from "./untold-job-changes.ts";

type MessageBehavior = Pick<BehaviorConfig, "defaultTimeZone" | "quietHours">;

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
      offers: [],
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

const nothingToSend = {
  _tag: "Confirmed",
  recordSent: Effect.void,
} as const;

interface ItemToSend {
  readonly index: number;
  readonly changes: UntoldJobChanges;
}

const itemDeliveryOf = Effect.fnUntraced(function* itemDeliveryOf(
  chat: OwnerChat,
  message: JobMessageRow,
  { index, changes }: ItemToSend
) {
  const item = itemsOf(message)[index];
  if (item !== undefined && isTextItem(item)) {
    if (index === textItemIndexOf(message)) {
      const text = textWithJobChanges(message, item.text, changes);
      return text === ""
        ? nothingToSend
        : yield* deliveryOf(chat, { ...message, text });
    }
    return yield* offersDeliveryOf(chat, {
      messageId: message.messageId,
      text: item.text,
      offers: [],
    });
  }
  const sent =
    item !== undefined && "page" in item
      ? yield* sendPageCardOf(chat, item.page)
      : yield* sendJobPictures(chat, item?.pictures ?? []);
  return sent._tag === "Confirmed" ? nothingToSend : sent;
});

const sendJobMessage = Effect.fnUntraced(function* sendJobMessage(
  queued: JobMessageRow,
  localTime: string,
  now: DateTime.Utc
) {
  const { database } = yield* AgentStorage;
  if (!(yield* claimJobMessage(database, queued, now))) {
    return;
  }
  if (queued.approvalsEventId !== null) {
    yield* (yield* Schedules).rearmWithoutFailing;
  }
  const chat = yield* ownerChat;
  if (chat === undefined) {
    yield* sendAgainLater(database, queued, now);
    return;
  }
  const changes = yield* takeJobChangesFor(queued);
  const message = withTextForChanges(queued, changes);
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
      ...Option.toArray(changes.receipt).map(receiptRowOf),
    ],
  });
  const { length } = itemsOf(message);
  if (message.itemsSent >= length) {
    yield* recordItemSent(database, message, length);
    return;
  }
  for (let index = message.itemsSent; index < length; index += 1) {
    if (!(yield* isStillQueued(database, message))) {
      return;
    }
    const delivery = yield* itemDeliveryOf(chat, message, {
      index,
      changes,
    }).pipe(inTranscriptTurn(message.messageId));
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
        Effect.andThen(
          index === textItemIndexOf(message)
            ? forgetToldJobChanges(database, changes.changeIds)
            : Effect.void
        ),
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
        .where(and(dueNow, eq(backgroundJobMessages.answersTap, false)));
    }
    const localTime = localTimeText(now, timeZone);
    const toSend = Option.isSome(quietEnd)
      ? due.filter(({ answersTap }) => answersTap)
      : due;
    for (const message of toSend) {
      yield* sendJobMessage(message, localTime, now).pipe(inPrimaryChannel);
    }
  },
  (send) =>
    BackgroundJobs.pipe(
      Effect.flatMap(({ inSendingTurn }) => inSendingTurn(send))
    )
);
