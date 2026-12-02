import { DateTime, Effect, Option, Schema } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { ReviewedCall } from "../model-gateway/tool-approval.ts";
import { markUntrustedContent } from "../notes/note.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { Inbox } from "../personal-agent/inbox.ts";
import type { OwnerMessageEvent } from "../personal-agent/inbox.ts";
import { originBurstOf } from "../personal-agent/origin-burst.ts";
import type { OwnWords } from "../personal-agent/own-words.ts";
import {
  ChangeUndos,
  sequenceOfReceiptItemId,
} from "../receipt/change-undos.ts";
import { reversedChangeWordsOf } from "../receipt/reversed-change.ts";
import { undoReceiptItemToolName } from "../receipt/undo-receipt-item-tool.ts";
import { localTimeOf } from "../time/local-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type {
  ChangeOwnerMessageSchema,
  FocusReviewRequest,
  ReversedChange,
  ReviewedMessage,
  ReviewRequest,
} from "./review-request.ts";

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

const messagesSinceApprovedRequest = Effect.fnUntraced(
  function* messagesSinceApprovedRequest(
    turnEventId: string,
    [first, ...others]: Burst
  ) {
    const inbox = yield* Inbox;
    if (first.eventId === turnEventId) {
      return [];
    }
    const requestEventIds = new Set(others.map((message) => message.eventId));
    const since = yield* inbox.allOwnWordsAfter(first.eventId);
    return since.filter((message) => !requestEventIds.has(message.eventId));
  }
);

const reviewedMessagesOf = Effect.fnUntraced(function* reviewedMessagesOf(
  turnEventId: string,
  earlierCount: number,
  view: Omit<MessageView, "current">
) {
  const inbox = yield* Inbox;
  const origin = yield* originBurstOf(turnEventId);
  const request: readonly OwnerMessageEvent[] = Option.getOrElse(
    origin,
    () => []
  );
  const before = yield* inbox.ownWordsBefore(
    request.at(0)?.eventId ?? turnEventId,
    earlierCount
  );
  const since = Option.isSome(origin)
    ? yield* messagesSinceApprovedRequest(turnEventId, origin.value)
    : [];
  const inArrivalOrder = [
    ...[...before, ...since].map((message) => ({ message, current: false })),
    ...request.map((message) => ({ message, current: true })),
  ].toSorted((left, right) => left.message.sequence - right.message.sequence);
  return inArrivalOrder.map(({ message, current }) =>
    reviewedMessageOf(message, { ...view, current })
  );
});

const plannedCallOf = ({ toolName, input, buttonName }: ReviewedCall) => ({
  tool: toolName,
  input,
  ...(buttonName === undefined
    ? {}
    : { buttonName: markUntrustedContent(buttonName) }),
});

const UndoCallInput = Schema.Struct({ itemId: Schema.String });

const decodeUndoCallInput = Schema.decodeUnknownOption(UndoCallInput);

const changeOwnerMessageOf = (
  message: Pick<OwnerMessageEvent, "text" | "sentAt" | "forwardOrigin">,
  { timeZone, redactor }: Omit<MessageView, "current">
): typeof ChangeOwnerMessageSchema.Type => {
  const sentAt = sentAtText(message.sentAt, timeZone);
  return message.forwardOrigin === undefined
    ? { sentAt, text: redactor.redact(message.text) }
    : { sentAt, forwarded: true };
};

const reversedChangeOf = Effect.fnUntraced(function* reversedChangeOf(
  { toolName, input }: ReviewedCall,
  view: Omit<MessageView, "current">
) {
  if (toolName !== undoReceiptItemToolName) {
    return Option.none<ReversedChange>();
  }
  const sequence = decodeUndoCallInput(input).pipe(
    Option.flatMap(({ itemId }) => sequenceOfReceiptItemId(itemId))
  );
  if (Option.isNone(sequence)) {
    return Option.none<ReversedChange>();
  }
  const undos = yield* ChangeUndos;
  const recorded = yield* undos.find(sequence.value).pipe(Effect.orDie);
  if (
    Option.isNone(recorded) ||
    !recorded.value.listed ||
    recorded.value.undone
  ) {
    return Option.none<ReversedChange>();
  }
  const { inverse, eventId, recordedAt } = recorded.value;
  const origin = yield* originBurstOf(eventId);
  return Option.some<ReversedChange>({
    ...reversedChangeWordsOf(inverse),
    madeAt: sentAtText(recordedAt, view.timeZone),
    ownerMessagesOfThatTurn: Option.getOrElse(origin, () => []).map((message) =>
      changeOwnerMessageOf(message, view)
    ),
  });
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
  const reversedChange = yield* reversedChangeOf(call, { timeZone, redactor });
  return {
    currentTime: currentTimeOf(yield* DateTime.now, timeZone),
    ownerMessages,
    plannedCall: plannedCallOf(call),
    ...(Option.isSome(reversedChange)
      ? { reversedChange: reversedChange.value }
      : {}),
  } satisfies ReviewRequest;
});

interface PlannedFocusReview {
  readonly turnEventId: string;
  readonly focus: string;
  readonly linkedOpenLoopCount: number;
  readonly behavior: BehaviorConfig;
  readonly redactor: Redactor["Service"];
}

export const focusReviewRequestOf = Effect.fnUntraced(
  function* focusReviewRequestOf({
    turnEventId,
    focus,
    linkedOpenLoopCount,
    behavior,
    redactor,
  }: PlannedFocusReview) {
    const timeZone = yield* ownerTimeZone(behavior);
    const ownerMessages = yield* reviewedMessagesOf(
      turnEventId,
      behavior.autoReviewRecentOwnerMessages,
      { timeZone, redactor }
    );
    return {
      currentTime: currentTimeOf(yield* DateTime.now, timeZone),
      ownerMessages,
      linkedOpenLoopCount,
      focus,
    } satisfies FocusReviewRequest;
  }
);
