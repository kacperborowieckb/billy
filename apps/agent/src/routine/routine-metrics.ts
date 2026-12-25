import { and, asc, eq, gte, lte } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { PickedEntry } from "./metric-aggregates.ts";
import type { MetricOutcome } from "./metric-answer.ts";
import type { MetricRow } from "./metric-columns.ts";
import { runMetric } from "./metric-engine.ts";
import type { RoutineDays } from "./metric-groups.ts";
import { maxRowsRead, overRowLimitReason } from "./metric.ts";
import type { Metric } from "./metric.ts";
import type { QueryMissKind } from "./query-miss-kinds.ts";
import { routineLabelOf } from "./routine-presentation.ts";
import { queryMisses, trackerEntries } from "./routine-schema.ts";
import { trackerOfRoutine } from "./routine-tracker.ts";
import type { StoredRoutine } from "./routines.ts";
import { decodeEntryValues, doneFieldKey } from "./tracker-fields.ts";

type Database = AgentStorage["Service"]["database"];

type RoutineById = (
  routineId: string
) => Effect.Effect<Option.Option<StoredRoutine>, unknown>;

export interface QueryMiss {
  readonly missId: string;
  readonly kind: QueryMissKind;
  readonly trackerId: string | undefined;
}

export interface MetricRequest {
  readonly routineId: string;
  readonly metric: Metric;
  readonly today: string;
  readonly ofEntry?: PickedEntry | undefined;
}

export type MetricResult =
  | { readonly _tag: "RoutineGone" }
  | { readonly _tag: "Ran"; readonly outcome: MetricOutcome };

type OtherRoutineDays =
  | { readonly _tag: "Gone" }
  | { readonly _tag: "OverLimit" }
  | { readonly _tag: "Found"; readonly days: RoutineDays };

interface ReadRange {
  readonly from: string | undefined;
  readonly to: string;
}

const readRangeOf = (metric: Metric, today: string): ReadRange => {
  const froms = [metric.from, metric.compareTo?.from];
  const tos = [metric.to ?? today, metric.compareTo?.to ?? ""];
  return {
    from: froms.includes(undefined) ? undefined : froms.toSorted()[0],
    to: tos.toSorted().at(-1) ?? today,
  };
};

export const makeRoutineMetrics = (database: Database, byId: RoutineById) => {
  const rowsOf = Effect.fnUntraced(function* rowsOf(
    trackerId: string,
    metric: Metric,
    { from, to }: ReadRange
  ) {
    const filters: SQL[] = [
      eq(trackerEntries.trackerId, trackerId),
      lte(trackerEntries.period, to),
    ];
    if (metric.drafts !== true) {
      filters.push(eq(trackerEntries.recordState, "confirmed"));
    }
    if (from !== undefined) {
      filters.push(gte(trackerEntries.period, from));
    }
    const rows = yield* database
      .select({
        period: trackerEntries.period,
        createdAt: trackerEntries.createdAt,
        values: trackerEntries.values,
      })
      .from(trackerEntries)
      .where(and(...filters))
      .orderBy(asc(trackerEntries.period), asc(trackerEntries.createdAt))
      .limit(maxRowsRead + 1);
    return rows.map((row): MetricRow => ({
      period: row.period,
      createdAt: row.createdAt,
      values: decodeEntryValues(row.values),
    }));
  });

  const routineDaysOf = Effect.fnUntraced(function* routineDaysOf(
    routineId: string,
    metric: Metric,
    range: ReadRange
  ) {
    const routine = yield* byId(routineId);
    const tracker = Option.flatMap(routine, trackerOfRoutine);
    if (Option.isNone(routine) || Option.isNone(tracker)) {
      return { _tag: "Gone" } satisfies OtherRoutineDays;
    }
    const rows = yield* rowsOf(tracker.value.trackerId, metric, range);
    if (rows.length > maxRowsRead) {
      return { _tag: "OverLimit" } satisfies OtherRoutineDays;
    }
    return {
      _tag: "Found",
      days: {
        name: routineLabelOf(routine.value),
        days: new Set(
          rows.flatMap(({ period, values }) =>
            values[doneFieldKey] === true ? [period] : []
          )
        ),
      },
    } satisfies OtherRoutineDays;
  });

  const keepMiss = Effect.fnUntraced(function* keepMiss({
    missId,
    kind,
    trackerId,
  }: QueryMiss) {
    yield* database
      .insert(queryMisses)
      .values({
        missId,
        kind,
        trackerId: trackerId ?? null,
        recordedAt: DateTime.formatIso(yield* DateTime.now),
      })
      .onConflictDoUpdate({
        target: queryMisses.missId,
        set: { trackerId: trackerId ?? null },
      });
  });

  const recordMiss = (kind: QueryMissKind, trackerId: string | undefined) =>
    keepMiss({ missId: crypto.randomUUID(), kind, trackerId });

  const answerMetric = Effect.fnUntraced(function* answerMetric({
    routineId,
    metric,
    today,
    ofEntry,
  }: MetricRequest) {
    const routine = yield* byId(routineId);
    const tracker = Option.flatMap(routine, trackerOfRoutine);
    if (Option.isNone(tracker)) {
      return { _tag: "RoutineGone" } satisfies MetricResult;
    }
    const range = readRangeOf(metric, today);
    const rows = yield* rowsOf(tracker.value.trackerId, metric, range);
    const other: OtherRoutineDays =
      metric.groupBy !== undefined && "routineDays" in metric.groupBy
        ? yield* routineDaysOf(metric.groupBy.routineDays, metric, range)
        : { _tag: "Gone" };
    if (other._tag === "OverLimit") {
      return {
        _tag: "Ran",
        outcome: { _tag: "OverLimit", reason: overRowLimitReason },
      } satisfies MetricResult;
    }
    const outcome = runMetric({
      metric,
      fields: tracker.value.fields,
      rows,
      today,
      routineDays: other._tag === "Found" ? other.days : undefined,
      ofEntry,
    });
    if (outcome._tag === "Unsupported") {
      yield* recordMiss(outcome.kind, tracker.value.trackerId);
    }
    return { _tag: "Ran", outcome } satisfies MetricResult;
  });

  return { answerMetric, recordMiss, keepMiss };
};
