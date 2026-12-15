import { Schema } from "effect";
import type { Effect } from "effect";

import {
  QueriedCount,
  readOperatorMetric,
  unreadableMetricLabel,
} from "./operator-metric-query.ts";
import type {
  OperatorMetricRead,
  OperatorMetricSourceResult,
} from "./operator-metric-query.ts";

export const compactionRateWindowHours = 24;

const minimumChatTurns = 10;
const chatTurnsForEachCompaction = 10;

const countedSessions = ["reply", "compaction"] as const;

const compactionRateQuery = (dataset: string) =>
  [
    "SELECT blob6 AS session, COUNT(DISTINCT blob5) AS runs",
    `FROM ${dataset}`,
    `WHERE timestamp > NOW() - INTERVAL '${compactionRateWindowHours}' HOUR`,
    "AND blob1 = 'model_step'",
    `AND blob6 IN (${countedSessions.map((session) => `'${session}'`).join(", ")})`,
    "GROUP BY session",
  ].join(" ");

const SessionRunsSchema = Schema.Struct({
  session: Schema.Literals(countedSessions),
  runs: QueriedCount,
});

export type CompactionRateResult = OperatorMetricRead<
  readonly (typeof SessionRunsSchema.Type)[]
>;

export const readCompactionRate = (
  configured: OperatorMetricSourceResult
): Effect.Effect<CompactionRateResult> =>
  readOperatorMetric(configured, {
    sqlOf: compactionRateQuery,
    rowSchema: SessionRunsSchema,
  });

export const compactionRateFinding = (
  result: Exclude<CompactionRateResult, { readonly _tag: "NotConfigured" }>
) => {
  if (result._tag === "Unreadable") {
    return { ok: false, label: unreadableMetricLabel(result.reason) };
  }
  const runsOf = (session: (typeof countedSessions)[number]) =>
    result.rows.find((row) => row.session === session)?.runs ?? 0;
  const compactions = runsOf("compaction");
  const chatTurns = runsOf("reply");
  return {
    ok:
      chatTurns < minimumChatTurns ||
      compactions * chatTurnsForEachCompaction <= chatTurns,
    label: `${compactions} Compactions for ${chatTurns} chat Turns (limit 1 for each ${chatTurnsForEachCompaction} chat Turns, checked from ${minimumChatTurns} chat Turns)`,
  };
};
