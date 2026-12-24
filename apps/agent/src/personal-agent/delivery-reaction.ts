import { Effect } from "effect";

import { Channel } from "../channels/channel.ts";
import type {
  OutgoingReaction,
  ReactionDelivery,
} from "../channels/channel.ts";
import { Journal } from "../journal/journal.ts";
import { Redactor } from "../tracing/redactor.ts";
import { recordSend } from "./delivery-send.ts";
import type { InboxEvent } from "./inbox.ts";
import type { FailedSend } from "./turn-failure.ts";
import { recordMetricsOfTurnReceipt } from "./turn-receipt-metrics.ts";

export const noReactionTargetReason =
  "The Turn has no Owner message to react to";

const recordReactionFailure = Effect.fnUntraced(function* recordReactionFailure(
  event: InboxEvent,
  { reason, httpStatus, failureKind }: FailedSend
) {
  const journal = yield* Journal;
  const redactor = yield* Redactor;
  const redacted = redactor.redact(reason);

  yield* journal.append({
    _tag: "ReplyFailed",
    eventId: event.eventId,
    reason: redacted,
    ...(httpStatus === undefined ? {} : { httpStatus }),
    ...(failureKind === undefined ? {} : { failureKind }),
  });
  return {
    _tag: "Failed",
    reason: redacted,
    httpStatus,
    failureKind,
  } as const;
});

const attemptReaction = Effect.fnUntraced(function* attemptReaction(
  event: InboxEvent,
  reaction: OutgoingReaction
) {
  const channel = yield* Channel;
  return yield* recordSend(event, channel.react(reaction));
});

const settledReaction = Effect.fnUntraced(function* settledReaction(
  event: InboxEvent,
  delivery: ReactionDelivery
) {
  if (delivery._tag === "Unconfirmed") {
    return yield* recordReactionFailure(event, {
      ...delivery,
      failureKind: "send_unconfirmed",
    });
  }
  if (delivery._tag === "Confirmed") {
    yield* recordMetricsOfTurnReceipt(event.eventId);
  }
  return delivery;
});

export const sendReaction = Effect.fnUntraced(function* sendReaction(
  event: InboxEvent,
  reaction: OutgoingReaction
) {
  const delivery = yield* attemptReaction(event, reaction);
  return yield* settledReaction(event, delivery);
});

export const react = Effect.fnUntraced(function* react(
  event: InboxEvent,
  emoji: string,
  replyTo: InboxEvent = event
) {
  const journal = yield* Journal;

  if (replyTo._tag !== "OwnerMessage") {
    return yield* recordReactionFailure(event, {
      reason: noReactionTargetReason,
    });
  }
  const reaction = {
    conversationId: replyTo.conversationId,
    channelMessageId: replyTo.channelMessageId,
    emoji,
  };
  yield* journal.append({
    _tag: "ReplyPlanned",
    eventId: event.eventId,
    text: "",
    reaction,
  });
  const first = yield* attemptReaction(event, reaction);
  const delivery =
    first._tag === "Unconfirmed"
      ? yield* attemptReaction(event, reaction)
      : first;
  return yield* settledReaction(event, delivery);
});
