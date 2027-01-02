import {
  and,
  eq,
  isNotNull,
  lt,
  lte,
  max,
  min,
  not,
  notExists,
  or,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { DateTime, Effect, Option } from "effect";

import {
  isAttachedToFeedback,
  wasSentInAttachedRun,
} from "../feedback/attached-to-feedback.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { conversationMessages } from "../personal-agent/conversation-schema.ts";
import { turnTraces } from "../personal-agent/storage-schema.ts";
import { earlierOf } from "../schedule/outcome-alarm-queries.ts";
import { wakeReasonRows } from "../wake-reason/wake-reason-schema.ts";
import type { TraceRetentionDays } from "./trace-retention-days.ts";
import {
  modelCallTraces,
  traceRequestParts,
  traceRequestPartUses,
  traceRetentionRuns,
} from "./trace-storage-schema.ts";

export type TraceRetentionRun = "Ran" | "NotDue";

const retentionRunInterval = { days: 1 } as const;

const retentionRetryDelay = { minutes: 1 } as const;

const instantOf = (iso: string | null | undefined) =>
  Option.fromNullishOr(iso).pipe(Option.flatMap(DateTime.make));

type Database = AgentStorage["Service"]["database"];

const lastRunAt = Effect.fnUntraced(function* lastRunAt(database: Database) {
  const [run] = yield* database
    .select({ ranAt: traceRetentionRuns.ranAt })
    .from(traceRetentionRuns);
  return instantOf(run?.ranAt);
});

const nextRunNotBefore = (lastRun: Option.Option<DateTime.Utc>) =>
  lastRun.pipe(
    Option.map((ranAt) => DateTime.add(ranAt, retentionRunInterval))
  );

const newerVersion = alias(traceRequestParts, "newer_version");

const isNotTheCurrentVersion = (database: Database) =>
  lt(
    traceRequestParts.lastUsedAt,
    database
      .select({ lastUsedAt: max(newerVersion.lastUsedAt) })
      .from(newerVersion)
      .where(
        and(
          eq(newerVersion.kind, traceRequestParts.kind),
          eq(newerVersion.task, traceRequestParts.task)
        )
      )
  );

const noTraceUsesTheVersion = (database: Database) =>
  notExists(
    database
      .select({ traceSequence: traceRequestPartUses.traceSequence })
      .from(traceRequestPartUses)
      .where(
        and(
          eq(traceRequestPartUses.kind, traceRequestParts.kind),
          eq(traceRequestPartUses.task, traceRequestParts.task),
          eq(traceRequestPartUses.hash, traceRequestParts.hash)
        )
      )
  );

const noModelCallUsesTheVersion = (database: Database) =>
  notExists(
    database
      .select({ sequence: modelCallTraces.sequence })
      .from(modelCallTraces)
      .where(
        and(
          eq(modelCallTraces.task, traceRequestParts.task),
          or(
            eq(modelCallTraces.systemHash, traceRequestParts.hash),
            eq(modelCallTraces.toolDefinitionsHash, traceRequestParts.hash)
          )
        )
      )
  );

const isFreeTrace = not(
  isAttachedToFeedback(turnTraces.eventId, turnTraces.recordedAt)
);

const isFreeModelCall = not(
  isAttachedToFeedback(modelCallTraces.eventId, modelCallTraces.recordedAt)
);

const isFreeWake = not(
  isAttachedToFeedback(wakeReasonRows.eventId, wakeReasonRows.wokeAt)
);

const isFreeRow = not(wasSentInAttachedRun(conversationMessages.sequence));

const deleteExpired = Effect.fnUntraced(function* deleteExpired(
  database: Database,
  now: DateTime.Utc,
  retentionDays: TraceRetentionDays
) {
  const cutoff = DateTime.formatIso(
    DateTime.subtract(now, { days: retentionDays })
  );
  yield* database
    .delete(turnTraces)
    .where(and(lte(turnTraces.recordedAt, cutoff), isFreeTrace));
  yield* database
    .delete(modelCallTraces)
    .where(and(lte(modelCallTraces.recordedAt, cutoff), isFreeModelCall));
  yield* database
    .delete(wakeReasonRows)
    .where(and(lte(wakeReasonRows.wokeAt, cutoff), isFreeWake));
  yield* database
    .delete(conversationMessages)
    .where(
      and(
        isNotNull(conversationMessages.compactedAt),
        lte(conversationMessages.compactedAt, cutoff),
        isFreeRow
      )
    );
  yield* database
    .delete(traceRequestParts)
    .where(
      and(
        isNotTheCurrentVersion(database),
        noTraceUsesTheVersion(database),
        noModelCallUsesTheVersion(database)
      )
    );
  yield* database
    .insert(traceRetentionRuns)
    .values({ slot: 0, ranAt: DateTime.formatIso(now) })
    .onConflictDoUpdate({
      target: traceRetentionRuns.slot,
      set: { ranAt: DateTime.formatIso(now) },
    });
});

export interface TraceRetention {
  readonly days: TraceRetentionDays;
  readonly retryNotBefore: Option.Option<DateTime.Utc>;
}

export const retentionRetryAfterFailure = DateTime.now.pipe(
  Effect.map((now) => DateTime.add(now, retentionRetryDelay))
);

const laterOf = (
  first: Option.Option<DateTime.Utc>,
  second: Option.Option<DateTime.Utc>
) =>
  Option.isSome(first) && Option.isSome(second)
    ? Option.some(DateTime.max(first.value, second.value))
    : Option.orElse(first, () => second);

export const runTraceRetentionWhenDue = Effect.fnUntraced(
  function* runTraceRetentionWhenDue({ days, retryNotBefore }: TraceRetention) {
    const { database } = yield* AgentStorage;
    const now = yield* DateTime.now;
    const notBefore = laterOf(
      nextRunNotBefore(yield* lastRunAt(database)),
      retryNotBefore
    );
    if (Option.isSome(notBefore) && DateTime.isLessThan(now, notBefore.value)) {
      return "NotDue" satisfies TraceRetentionRun;
    }
    yield* database.transaction(() => deleteExpired(database, now, days));
    return "Ran" satisfies TraceRetentionRun;
  }
);

export const retryNotBeforeAfterRetention = (retention: TraceRetention) =>
  runTraceRetentionWhenDue(retention).pipe(
    Effect.map((run) =>
      run === "Ran" ? Option.none() : retention.retryNotBefore
    ),
    Effect.catchCause((cause) =>
      Effect.logError("The Trace retention step failed", cause).pipe(
        Effect.andThen(retentionRetryAfterFailure),
        Effect.map(Option.some)
      )
    )
  );

const oldestExpiringAt = Effect.fnUntraced(function* oldestExpiringAt(
  database: Database
) {
  const [trace] = yield* database
    .select({ recordedAt: min(turnTraces.recordedAt) })
    .from(turnTraces)
    .where(isFreeTrace);
  const [row] = yield* database
    .select({ compactedAt: min(conversationMessages.compactedAt) })
    .from(conversationMessages)
    .where(and(isNotNull(conversationMessages.compactedAt), isFreeRow));
  const [wake] = yield* database
    .select({ wokeAt: min(wakeReasonRows.wokeAt) })
    .from(wakeReasonRows)
    .where(isFreeWake);
  const [call] = yield* database
    .select({ recordedAt: min(modelCallTraces.recordedAt) })
    .from(modelCallTraces)
    .where(isFreeModelCall);
  return earlierOf(
    earlierOf(instantOf(trace?.recordedAt), instantOf(row?.compactedAt)),
    earlierOf(instantOf(wake?.wokeAt), instantOf(call?.recordedAt))
  );
});

export const traceRetentionAlarmAt = Effect.fnUntraced(
  function* traceRetentionAlarmAt(
    database: Database,
    { days, retryNotBefore }: TraceRetention
  ) {
    const oldest = yield* oldestExpiringAt(database);
    const nextRun = nextRunNotBefore(yield* lastRunAt(database));
    return oldest.pipe(
      Option.flatMap((instant) =>
        laterOf(
          laterOf(Option.some(DateTime.add(instant, { days })), nextRun),
          retryNotBefore
        )
      )
    );
  }
);
