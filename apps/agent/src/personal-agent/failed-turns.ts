import { Effect } from "effect";

import type { FailedTurn } from "../edge/operator-contract.ts";
import { Journal } from "../journal/journal.ts";
import type { JournalEntry } from "../journal/journal.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import type { FailureKind } from "./storage-values.ts";
import { stepsNotKeptReason, unconfirmedSendReason } from "./turn-failure.ts";
import { turnTimeLimitReason } from "./turn-record.ts";

export const failedTurnsLimit = 100;

const operatorReasons: Readonly<Record<FailureKind, string>> = {
  model_timeout: "The model did not answer in time in any attempt",
  turn_time_limit: turnTimeLimitReason,
  gateway_error: "The call to the model through AI Gateway failed",
  model_error: "The model run failed outside the model call",
  invalid_output: "The model gave an answer that code could not use",
  step_limit: "The model did not give a final answer within the step limit",
  steps_not_kept: stepsNotKeptReason,
  send_failed: "The message to the Owner did not send",
  send_unconfirmed: unconfirmedSendReason,
};

export const unknownKindReason =
  "The Journal has no failure kind for this Turn, because an earlier version recorded it";

export const turnFailedEntries = (entries: readonly JournalEntry[]) =>
  entries.flatMap(({ recordedAt, record }) =>
    record._tag === "TurnFailed" ? [{ recordedAt, record }] : []
  );

export const failedTurnOf = Effect.fnUntraced(function* failedTurnOf({
  recordedAt,
  record: { eventId, failure },
}: ReturnType<typeof turnFailedEntries>[number]) {
  const traces = yield* TurnTraces;
  const traceIds = yield* traces.sequencesForEvent(eventId);
  return {
    eventId,
    recordedAt,
    turnKind: failure?.turnKind ?? null,
    failureKind: failure?.kind ?? null,
    httpStatus: failure?.httpStatus ?? null,
    modelId: failure?.modelId ?? null,
    reason:
      failure === undefined ? unknownKindReason : operatorReasons[failure.kind],
    traceIds,
  } satisfies FailedTurn;
});

export const failedTurnsSince = Effect.fnUntraced(function* failedTurnsSince(
  since: string | undefined
) {
  const journal = yield* Journal;
  const newest = yield* journal.readNewestOfKind({
    kind: "TurnFailed",
    since,
    limit: failedTurnsLimit + 1,
  });
  return {
    failures: yield* Effect.forEach(
      turnFailedEntries(newest.slice(0, failedTurnsLimit)),
      failedTurnOf
    ),
    truncated: newest.length > failedTurnsLimit,
  };
});
