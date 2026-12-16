import { Effect, Option } from "effect";

import { forgottenText } from "../forget/forget-stub.ts";
import { answeringTurnEventIdOf, Journal } from "../journal/journal.ts";
import { Conversation } from "../personal-agent/conversation.ts";
import { trustLevelOfEvent } from "../personal-agent/event-trust.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import type { OwnerMessageEvent } from "../personal-agent/inbox.ts";
import type { MessageInReview } from "./memory-change-check.ts";

export interface MessageRange {
  readonly after: number;
  readonly through: number | undefined;
}

export const newOwnerMessages = Effect.fnUntraced(function* newOwnerMessages({
  after,
  through,
}: MessageRange) {
  const inbox = yield* Inbox;
  const ownWords = yield* inbox.settledOwnWordsAfter(after);
  const inRange = ownWords.filter(
    ({ sequence }) => through === undefined || sequence <= through
  );
  return (yield* inbox.ownerMessagesWithIds(
    inRange.map(({ eventId }) => eventId)
  )).filter((event) => trustLevelOfEvent(event) === "owner");
});

export const inReview = Effect.fnUntraced(function* inReview(
  event: OwnerMessageEvent
) {
  const journal = yield* Journal;
  const entries = yield* journal.readForEvent(event.eventId);
  return {
    event,
    turnEventId: answeringTurnEventIdOf(entries) ?? event.eventId,
  } satisfies MessageInReview;
});

export const ownerReplyBefore = Effect.fnUntraced(function* ownerReplyBefore(
  turnEventId: string
) {
  const conversation = yield* Conversation;
  return (yield* conversation.textBeforeTurn(turnEventId)).pipe(
    Option.filter(
      ({ text, trustLevel }) => trustLevel === "owner" && text !== forgottenText
    ),
    Option.map(({ text }) => text)
  );
});
