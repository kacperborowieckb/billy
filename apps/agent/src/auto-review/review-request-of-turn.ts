import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { ReviewedCall } from "../model-gateway/tool-approval.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import { originBurstOf } from "../personal-agent/origin-burst.ts";
import type { ReviewMessage } from "../personal-agent/review-messages.ts";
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
  readonly timeZone: Option.Option<DateTime.TimeZone>;
  readonly redactor: Redactor["Service"];
}

const reviewedMessageOf = (
  { sentAt, current, text, forwardOrigin }: ReviewMessage,
  { timeZone, redactor }: MessageView
): ReviewedMessage => {
  const sent = { sentAt: sentAtText(sentAt, timeZone), current };
  return forwardOrigin === null
    ? { ...sent, text: redactor.redact(text) }
    : { ...sent, forwarded: true };
};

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
  const inbox = yield* Inbox;
  const timeZone = yield* ownerTimeZone(behavior);
  const burst = yield* originBurstOf(turnEventId);
  const messages = yield* inbox.reviewMessages({
    turnEventId,
    currentEventIds: Option.match(burst, {
      onNone: () => [],
      onSome: (events) => events.map((event) => event.eventId),
    }),
    earlierCount: behavior.autoReviewRecentOwnerMessages,
  });
  return {
    currentTime: currentTimeOf(yield* DateTime.now, timeZone),
    ownerMessages: messages.map((message) =>
      reviewedMessageOf(message, { timeZone, redactor })
    ),
    plannedCall: { tool: call.toolName, input: call.input },
  } satisfies ReviewRequest;
});
