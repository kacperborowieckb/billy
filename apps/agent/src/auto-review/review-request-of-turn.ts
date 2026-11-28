import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { ReviewedCall } from "../model-gateway/tool-approval.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import type { OwnerMessageEvent } from "../personal-agent/inbox.ts";
import { originBurstOf } from "../personal-agent/origin-burst.ts";
import type { OwnWords } from "../personal-agent/own-words.ts";
import { localTimeOf } from "../time/local-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type { ReviewedMessage, ReviewRequest } from "./review-request.ts";

const sentAtText = (
  sentAt: string,
  timeZone: Option.Option<DateTime.TimeZone>
) =>
  Option.match(timeZone, {
    onNone: () => sentAt,
    onSome: (zone) => localTimeOf(DateTime.makeUnsafe(sentAt), zone),
  });

const currentTimeOf = (
  now: DateTime.Utc,
  timeZone: Option.Option<DateTime.TimeZone>
) =>
  Option.match(timeZone, {
    onNone: () =>
      `Current time in UTC: ${DateTime.formatIso(now)}. The time zone of the Owner is not known.`,
    onSome: (zone) =>
      `Current local time of the Owner: ${localTimeOf(now, zone)} (time zone ${DateTime.zoneToString(zone)}).`,
  });

interface MessageView {
  readonly current: boolean;
  readonly timeZone: Option.Option<DateTime.TimeZone>;
  readonly redactor: Redactor["Service"];
}

type SentMessage =
  | OwnWords
  | Pick<OwnerMessageEvent, "sequence" | "text" | "sentAt" | "forwardOrigin">;

const reviewedMessageOf = (
  message: SentMessage,
  { current, timeZone, redactor }: MessageView
): ReviewedMessage => {
  const sent = { sentAt: sentAtText(message.sentAt, timeZone), current };
  return "forwardOrigin" in message && message.forwardOrigin !== undefined
    ? { ...sent, forwarded: true }
    : { ...sent, text: redactor.redact(message.text) };
};

const reviewedMessagesOf = Effect.fnUntraced(function* reviewedMessagesOf(
  turnEventId: string,
  earlierCount: number,
  view: Omit<MessageView, "current">
) {
  const inbox = yield* Inbox;
  const origin = yield* originBurstOf(turnEventId);
  const answersApproval = Option.exists(
    origin,
    ([first]) => first.eventId !== turnEventId
  );
  const request: readonly OwnerMessageEvent[] = Option.getOrElse(
    origin,
    () => []
  );
  const earlier = yield* inbox.ownWords({
    beforeEventId: answersApproval ? Option.none() : Option.some(turnEventId),
    exceptEventIds: request.map((message) => message.eventId),
    count: earlierCount,
  });
  const inArrivalOrder = [
    ...earlier.map((message) => ({ message, current: false })),
    ...request.map((message) => ({ message, current: true })),
  ].toSorted((left, right) => left.message.sequence - right.message.sequence);
  return inArrivalOrder.map(({ message, current }) =>
    reviewedMessageOf(message, { ...view, current })
  );
});

interface PlannedReview {
  readonly turnEventId: string;
  readonly call: ReviewedCall;
  readonly behavior: BehaviorConfig;
  readonly redactor: Redactor["Service"];
}

export const reviewRequestOf = Effect.fnUntraced(function* reviewRequestOf({
  turnEventId,
  call,
  behavior,
  redactor,
}: PlannedReview) {
  const timeZone = yield* ownerTimeZone(behavior);
  const ownerMessages = yield* reviewedMessagesOf(
    turnEventId,
    behavior.autoReviewRecentOwnerMessages,
    { timeZone, redactor }
  );
  return {
    currentTime: currentTimeOf(yield* DateTime.now, timeZone),
    ownerMessages,
    plannedCall: { tool: call.toolName, input: call.input },
  } satisfies ReviewRequest;
});
