import { Effect } from "effect";

import { Channel } from "../channels/channel.ts";
import type { OutgoingReaction as Reaction } from "../channels/channel.ts";
import { Journal } from "../journal/journal.ts";
import type { JournalEntry } from "../journal/journal.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import type { OperatorMetric } from "../tracing/operator-metrics.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import type { EventTurnTrace } from "../tracing/turn-trace.ts";
import { lastOf, latestPlanOf, textPlanOf } from "./delivery-plans.ts";
import { sendPlanned } from "./delivery-send.ts";
import { logFailedTurn } from "./failed-turn-log.ts";
import { Inbox } from "./inbox.ts";
import type { InboxEvent } from "./inbox.ts";
import type {
  FailedTurnKind,
  FailureKind,
  SendFailureKind,
} from "./storage-values.ts";
import { unconfirmedSend } from "./turn-failure.ts";
import type { TurnFailure } from "./turn-failure.ts";
import { recordUnmeasuredTurnFailure } from "./turn-metric.ts";
import { recordMetricsOfTurnReceipt } from "./turn-receipt-metrics.ts";
import type { TurnSession } from "./turn-session.ts";

export const honestFailureText =
  "Sorry, I could not answer that. Please try again in a moment.";

const failureHints: Partial<Record<FailureKind, string>> = {
  model_timeout: "The model did not answer in time.",
  turn_time_limit: "It took too long, so a smaller request can help.",
  step_limit: "It needed too many steps, so a smaller request can help.",
};

export const withFailureHint = (
  text: string,
  kind: FailureKind | undefined
) => {
  const hint = kind === undefined ? undefined : failureHints[kind];
  return hint === undefined ? text : `${text} ${hint}`;
};

export const failureNoticeText = (kind: FailureKind | undefined) =>
  withFailureHint(honestFailureText, kind);

export type DeliveryState =
  | { readonly _tag: "Unsent" }
  | { readonly _tag: "Silent" }
  | {
      readonly _tag: "Sent";
      readonly text: string | undefined;
      readonly reaction: string | undefined;
      readonly channelMessageId: string;
    }
  | {
      readonly _tag: "SendFailed";
      readonly text: string | undefined;
      readonly reason: string;
      readonly httpStatus?: number | undefined;
      readonly failureKind?: SendFailureKind | undefined;
      readonly mayBeInChat?: boolean | undefined;
    }
  | { readonly _tag: "Unconfirmed"; readonly text: string | undefined }
  | { readonly _tag: "ReactionUnconfirmed"; readonly reaction: Reaction }
  | {
      readonly _tag: "SendFailureRecorded";
      readonly text: string | undefined;
      readonly reason: string;
      readonly failureKind?: SendFailureKind | undefined;
      readonly mayBeInChat?: boolean | undefined;
    }
  | {
      readonly _tag: "FailedNoticePending";
      readonly failureKind?: FailureKind | undefined;
    }
  | { readonly _tag: "FailedNoticeSent"; readonly text: string }
  | {
      readonly _tag: "FailedNoticeRefused";
      readonly text: string | undefined;
      readonly reason: string;
    }
  | {
      readonly _tag: "FailedNoticeUnconfirmed";
      readonly text: string | undefined;
    };

const failedStateOf = (entries: readonly JournalEntry[]): DeliveryState => {
  const hasSendStarted = entries.some(
    (entry) => entry.record._tag === "SendStarted"
  );
  const planned = textPlanOf(entries);
  const sent = lastOf(entries, "ReplySent");
  const sendFailed = lastOf(entries, "ReplyFailed");
  const turnFailed = lastOf(entries, "TurnFailed");
  const firstPlanned = entries.find(
    ({ record }) => record._tag === "ReplyPlanned"
  );
  const lastTurnFailed = entries.findLast(
    (entry) => entry.record._tag === "TurnFailed"
  );
  const reason = turnFailed?.reason ?? "";

  if (
    sendFailed !== undefined &&
    firstPlanned !== undefined &&
    lastTurnFailed !== undefined &&
    firstPlanned.sequence < lastTurnFailed.sequence
  ) {
    return {
      _tag: "SendFailureRecorded",
      text: planned?.text,
      reason,
      failureKind: sendFailed.failureKind,
      mayBeInChat: sendFailed.mayBeInChat,
    };
  }
  if (!hasSendStarted && sendFailed === undefined) {
    return {
      _tag: "FailedNoticePending",
      failureKind: turnFailed?.failure?.kind,
    };
  }
  if (sent !== undefined && planned !== undefined) {
    return { _tag: "FailedNoticeSent", text: planned.text };
  }
  return sendFailed === undefined
    ? { _tag: "FailedNoticeUnconfirmed", text: planned?.text }
    : { _tag: "FailedNoticeRefused", text: planned?.text, reason };
};

export const deliveryStateOfEntries = (
  entries: readonly JournalEntry[]
): DeliveryState => {
  const hasTag = (tag: JournalEntry["record"]["_tag"]) =>
    entries.some((entry) => entry.record._tag === tag);
  const { planned, reaction } = latestPlanOf(entries);
  const sent = lastOf(entries, "ReplySent");
  const sendFailed = lastOf(entries, "ReplyFailed");

  if (hasTag("TurnFailed")) {
    return failedStateOf(entries);
  }
  if (hasTag("StayedSilent")) {
    return { _tag: "Silent" };
  }
  if (sent !== undefined) {
    return {
      _tag: "Sent",
      text: planned?.text,
      reaction: reaction?.emoji,
      channelMessageId: sent.channelMessageId,
    };
  }
  if (sendFailed !== undefined) {
    return {
      _tag: "SendFailed",
      text: planned?.text,
      reason: sendFailed.reason,
      httpStatus: sendFailed.httpStatus,
      failureKind: sendFailed.failureKind,
      mayBeInChat: sendFailed.mayBeInChat,
    };
  }
  if (!hasTag("SendStarted")) {
    return { _tag: "Unsent" };
  }
  return reaction === undefined
    ? { _tag: "Unconfirmed", text: planned?.text }
    : { _tag: "ReactionUnconfirmed", reaction };
};

export const deliveryStateOf = (eventId: string) =>
  Journal.pipe(
    Effect.flatMap((journal) => journal.readForEvent(eventId)),
    Effect.map(deliveryStateOfEntries)
  );

export const mayHaveReachedOwner = (state: DeliveryState) => {
  switch (state._tag) {
    case "Sent":
    case "Unconfirmed": {
      return true;
    }
    case "SendFailed":
    case "SendFailureRecorded": {
      return (
        state.mayBeInChat === true ||
        state.failureKind === unconfirmedSend.failureKind
      );
    }
    default: {
      return false;
    }
  }
};

export const send = Effect.fnUntraced(function* send(
  event: InboxEvent,
  text: string,
  replyTo: InboxEvent = event
) {
  const channel = yield* Channel;
  return yield* sendPlanned({
    event,
    text,
    replyTo,
    attempt: (message) => channel.send(message),
  });
});

const appendEntry = (record: JournalEntry["record"]) =>
  Journal.pipe(Effect.flatMap((journal) => journal.append(record)));

export const staySilent = (event: InboxEvent) =>
  appendEntry({ _tag: "StayedSilent", eventId: event.eventId }).pipe(
    Effect.andThen(recordMetricsOfTurnReceipt(event.eventId))
  );

const modelIdOfTrace = (eventId: string) =>
  TurnTraces.pipe(
    Effect.flatMap((traces) => traces.readForEvent(eventId)),
    Effect.map((recorded) =>
      recorded
        .flatMap(({ trace }) => ("modelId" in trace ? [trace.modelId] : []))
        .at(-1)
    ),
    Effect.catchCause(() =>
      Effect.logWarning(
        "The model id of a failed Turn could not be read from its Traces"
      ).pipe(Effect.as(undefined))
    )
  );

const withModelIdOfTrace = Effect.fnUntraced(function* withModelIdOfTrace(
  eventId: string,
  failure: TurnFailure
) {
  return failure.modelId === undefined
    ? { ...failure, modelId: yield* modelIdOfTrace(eventId) }
    : failure;
});

export const recordFailure = Effect.fnUntraced(function* recordFailure(
  event: InboxEvent,
  turnKind: FailedTurnKind,
  failure: TurnFailure
) {
  const journal = yield* Journal;
  const { eventId } = event;
  const { kind, reason, httpStatus, modelId } = yield* withModelIdOfTrace(
    eventId,
    failure
  );
  const record = {
    kind,
    turnKind,
    ...(httpStatus === undefined ? {} : { httpStatus }),
    ...(modelId === undefined ? {} : { modelId }),
  };

  yield* logFailedTurn({ ownerId: journal.ownerId, eventId, ...record });
  yield* journal.append({
    _tag: "TurnFailed",
    eventId,
    reason,
    failure: record,
  });
});

export const fail = Effect.fnUntraced(function* fail(
  event: InboxEvent,
  turnKind: FailedTurnKind,
  failure: TurnFailure
) {
  const inbox = yield* Inbox;

  yield* recordFailure(event, turnKind, failure);
  yield* inbox.markFailed([event]);
});

export const failOutsideModelTurn = Effect.fnUntraced(
  function* failOutsideModelTurn(
    event: InboxEvent,
    turnKind: FailedTurnKind,
    failure: TurnFailure
  ) {
    const { ownerId } = yield* Journal;
    const { eventId } = event;
    const resolved = yield* withModelIdOfTrace(eventId, failure);
    if (turnKind !== "reminder") {
      yield* recordUnmeasuredTurnFailure({
        ownerId,
        eventId,
        result: "send_failed",
        failure: resolved,
      });
    }
    yield* fail(event, turnKind, resolved);
  }
);

interface FailureNotice {
  readonly event: InboxEvent;
  readonly session: TurnSession;
  readonly text: string;
  readonly replyTo?: InboxEvent | undefined;
}

export const sendFailureNotice = Effect.fnUntraced(function* sendFailureNotice({
  event,
  session,
  text,
  replyTo = event,
}: FailureNotice) {
  const inbox = yield* Inbox;

  const delivery = yield* send(event, text, replyTo);
  if (delivery._tag !== "Failed") {
    yield* session.rememberFailureNotice(event.eventId, text);
  }
  yield* inbox.markFailed([event]);
});

interface NoticedFailure extends Omit<FailureNotice, "text"> {
  readonly turnKind: FailedTurnKind;
  readonly failure: TurnFailure;
}

export const failWithNotice = Effect.fnUntraced(function* failWithNotice({
  event,
  session,
  turnKind,
  failure,
  replyTo,
}: NoticedFailure) {
  yield* recordFailure(event, turnKind, failure);
  yield* sendFailureNotice({
    event,
    session,
    text: failureNoticeText(failure.kind),
    replyTo,
  });
});

export const recordUnconfirmedSend = (event: InboxEvent) =>
  appendEntry({
    _tag: "ReplyFailed",
    eventId: event.eventId,
    ...unconfirmedSend,
  });

interface EventOutcome {
  readonly trace: EventTurnTrace;
  readonly metric: OperatorMetric;
}

export const recordOutcome = Effect.fnUntraced(function* recordOutcome({
  trace,
  metric,
}: EventOutcome) {
  const traces = yield* TurnTraces;
  const metrics = yield* OperatorMetrics;

  const recorded = yield* traces.readForEvent(trace.eventId);
  if (recorded.length > 0) {
    return;
  }
  yield* metrics.record(metric);
  yield* traces.record(trace);
});
