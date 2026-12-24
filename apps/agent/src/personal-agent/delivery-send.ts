import { Effect, Option } from "effect";
import type { SqlError } from "effect/sql/SqlError";

import { grantListOfSteps } from "../approval/grant-list-of-steps.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import {
  listedOwnShowJobOffersOf,
  showJobOffersOfStart,
} from "../background-job/show-job-offers.ts";
import {
  appChannelName,
  appConversationId,
} from "../channels/app/mobile-channel.ts";
import { Channel } from "../channels/channel.ts";
import type {
  ApprovalMessage,
  ApprovalRequest,
  Delivery,
  MessageCopy,
  OutgoingMessage,
  ReactionDelivery,
} from "../channels/channel.ts";
import { isSettledOffer, textWithUndoneLines } from "../channels/undo-offer.ts";
import { inTranscriptTurn } from "../display-transcript/display-transcript.ts";
import { briefGoalLinesOf } from "../goal-plan/brief-goals.ts";
import { Journal } from "../journal/journal.ts";
import { briefClosesLineOf } from "../night-review/brief-closes.ts";
import { ownWorkOffersOf } from "../own-work/own-work-offers.ts";
import { messageWithChanges } from "../receipt/message-with-changes.ts";
import { recordReceiptMetrics } from "../receipt/receipt-metrics.ts";
import { UndoMessages } from "../receipt/undo-messages.ts";
import { undoOffersOf } from "../receipt/undo-offers-of.ts";
import { undoneItemIdsOf } from "../receipt/undo-output.ts";
import { briefSkippedReminderLinesOf } from "../reminder-check/brief-skipped-reminders.ts";
import { Redactor } from "../tracing/redactor.ts";
import { AgentStorage } from "./agent-storage.ts";
import type { InboxEvent } from "./inbox.ts";
import { OwnerChannelConversation } from "./owner-channel-conversation.ts";
import { shownOfferOf, showWhenSettled } from "./settled-offers.ts";
import { TurnProgress } from "./turn-progress.ts";

export const noOwnerConversationReason =
  "The Owner has no Channel conversation to send to yet";

type SentRecord = ReturnType<Journal["Service"]["append"]>;

type RecordConfirmed = (
  recordSent: SentRecord
) => Effect.Effect<void, Effect.Error<SentRecord> | SqlError>;

const recordAsIs: RecordConfirmed = (recordSent) => recordSent;

export const recordSend = Effect.fnUntraced(function* recordSend<
  Attempted extends ReactionDelivery,
  Requirements,
>(
  event: InboxEvent,
  attempt: Effect.Effect<Attempted, never, Requirements>,
  recordConfirmed: RecordConfirmed = recordAsIs
) {
  const journal = yield* Journal;
  const redactor = yield* Redactor;

  yield* journal.append({ _tag: "SendStarted", eventId: event.eventId });
  const delivery: ReactionDelivery = yield* attempt.pipe(
    inTranscriptTurn(event.eventId)
  );

  if (delivery._tag === "Unconfirmed") {
    return delivery as Extract<Attempted, { readonly _tag: "Unconfirmed" }>;
  }
  if (delivery._tag === "Failed") {
    const reason = redactor.redact(delivery.reason);
    const { httpStatus, mayBeInChat } = delivery;
    yield* journal.append({
      _tag: "ReplyFailed",
      eventId: event.eventId,
      reason,
      ...(httpStatus === undefined ? {} : { httpStatus }),
      ...(mayBeInChat === undefined ? {} : { mayBeInChat }),
    });
    return { _tag: "Failed", reason, httpStatus } as const;
  }
  const { channelMessageId } = delivery;
  yield* recordConfirmed(
    journal.append({
      _tag: "ReplySent",
      eventId: event.eventId,
      channelMessageId,
      ...(delivery.earlierChannelMessageIds === undefined
        ? {}
        : { earlierChannelMessageIds: delivery.earlierChannelMessageIds }),
    })
  );
  return {
    _tag: "Confirmed",
    channelMessageId: delivery.channelMessageId,
    ...("undoMessages" in delivery && delivery.undoMessages !== undefined
      ? { undoMessages: delivery.undoMessages }
      : {}),
  } as const;
});

export const destinationOf = Effect.fnUntraced(function* destinationOf(
  event: InboxEvent
) {
  const ownerConversation = yield* OwnerChannelConversation;
  const channel = yield* Channel;
  if (event._tag === "OwnerMessage") {
    const { conversationId, channelMessageId } = event;
    const answersNewestMessage = yield* ownerConversation
      .isNewestMessage(event.channel, conversationId, channelMessageId)
      .pipe(
        Effect.catchCause((cause) =>
          Effect.logError(
            "The newest message was not read, so the reply quotes",
            cause
          ).pipe(Effect.as(false))
        )
      );
    return answersNewestMessage
      ? { conversationId }
      : { conversationId, inReplyTo: channelMessageId };
  }
  if (event._tag === "ApprovalAnswered") {
    return { conversationId: event.conversationId };
  }
  const current = yield* ownerConversation.of(channel.name);
  return current === undefined
    ? undefined
    : { conversationId: current.conversationId };
});

export type Destination = NonNullable<
  Effect.Success<ReturnType<typeof destinationOf>>
>;

export interface PlannedSend {
  readonly event: InboxEvent;
  readonly text: string;
  readonly replyTo: InboxEvent;
  readonly attempt: (message: OutgoingMessage) => Effect.Effect<Delivery>;
  readonly recordConfirmed?: RecordConfirmed;
}

export const sendPlanned = Effect.fnUntraced(function* sendPlanned({
  event,
  text,
  replyTo,
  attempt,
  recordConfirmed,
}: PlannedSend) {
  const journal = yield* Journal;
  const progress = yield* TurnProgress;
  const receipt = yield* progress.receiptFor(event.eventId);
  const completedSteps = yield* progress.completedFor(event.eventId);
  const grantList = grantListOfSteps(completedSteps);
  const closesLine = yield* briefClosesLineOf(event.eventId);
  const goals = yield* briefGoalLinesOf(event.eventId);
  const skippedReminders = yield* briefSkippedReminderLinesOf(event.eventId);

  yield* journal.append({
    _tag: "ReplyPlanned",
    eventId: event.eventId,
    text,
  });
  const destination = yield* destinationOf(replyTo);
  if (destination === undefined) {
    yield* journal.append({
      _tag: "ReplyFailed",
      eventId: event.eventId,
      reason: noOwnerConversationReason,
    });
    return { _tag: "Failed", reason: noOwnerConversationReason } as const;
  }
  const offers = yield* Effect.forEach(
    [
      ...(yield* undoOffersOf(event.eventId, receipt)),
      ...Option.match(closesLine, {
        onNone: () => [],
        onSome: ({ offers: closeOffers }) => closeOffers,
      }),
      ...goals.offers,
      ...(yield* showJobOffersOfStart(event.eventId)),
      ...listedOwnShowJobOffersOf(completedSteps),
      ...(yield* ownWorkOffersOf(event, completedSteps)),
      ...Option.match(grantList, {
        onNone: () => [],
        onSome: (list) => list.offers,
      }),
    ],
    shownOfferOf
  );
  const sentText = [
    messageWithChanges(text, receipt),
    ...Option.toArray(closesLine).map(({ line }) => line),
    ...skippedReminders,
    ...goals.lines,
    ...Option.toArray(grantList).map(({ lines }) => lines),
  ]
    .filter((part) => part !== "")
    .join("\n\n");
  const delivery = yield* recordSend(
    event,
    attempt({
      ...destination,
      text: textWithUndoneLines(sentText, offers),
      ...(offers.length === 0 ? {} : { undoOffers: offers }),
    }),
    recordConfirmed
  );
  if (delivery._tag === "Confirmed" && delivery.undoMessages !== undefined) {
    yield* (yield* UndoMessages).record({
      eventId: event.eventId,
      conversationIdOf: (channel) =>
        channel === appChannelName
          ? appConversationId
          : destination.conversationId,
      messages: delivery.undoMessages,
      text: sentText,
      offers,
    });
    yield* Effect.forEach(
      offers.filter((offer) => !isSettledOffer(offer)),
      ({ receiptItemId }) => showWhenSettled(receiptItemId),
      { discard: true }
    );
  }
  yield* Effect.forEach(undoneItemIdsOf(completedSteps), showWhenSettled, {
    discard: true,
  });
  if (delivery._tag !== "Failed") {
    yield* recordReceiptMetrics(event.eventId, receipt);
  }
  return delivery;
});

export interface ApprovalSend {
  readonly event: InboxEvent;
  readonly text: string;
  readonly approvals: readonly [ApprovalRequest, ...ApprovalRequest[]];
  readonly replyTo: InboxEvent;
}

export const sendWithApprovals = Effect.fnUntraced(function* sendWithApprovals({
  event,
  text,
  approvals,
  replyTo,
}: ApprovalSend) {
  const channel = yield* Channel;
  const pendingApprovals = yield* PendingApprovals;
  const { database } = yield* AgentStorage;
  let approvalMessages: readonly ApprovalMessage[] = [];
  let copy: MessageCopy | undefined;
  const delivery = yield* sendPlanned({
    event,
    text,
    replyTo,
    attempt: (message) =>
      channel.sendWithApprovals({ ...message, approvals }).pipe(
        Effect.tap((sent) =>
          Effect.sync(() => {
            if (sent._tag === "Confirmed") {
              ({ approvalMessages, copy } = sent);
            }
          })
        )
      ),
    recordConfirmed: (recordSent) =>
      database.transaction(() =>
        recordSent.pipe(
          Effect.andThen(
            pendingApprovals.openDrafts({
              turnEventId: event.eventId,
              channel: channel.name,
              approvalMessages,
              copy,
            })
          )
        )
      ),
  });
  return delivery._tag === "Confirmed"
    ? { ...delivery, approvalMessages }
    : delivery;
});
