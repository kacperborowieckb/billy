import { Schema } from "effect";
import type { Effect } from "effect";

import { frictionKinds } from "../src/tracing/friction-values.ts";
import type {
  ApprovalAnswerPath,
  ApprovalAnswerResult,
} from "../src/tracing/friction-values.ts";
import {
  QueriedCount,
  readOperatorMetric,
  unreadableMetricLabel,
} from "./operator-metric-query.ts";
import type {
  OperatorMetricRead,
  OperatorMetricSourceResult,
} from "./operator-metric-query.ts";

export const frictionCountsWeeks = 4;

const invalidToolInputKind = "invalid_tool_input";

const countedKinds = [
  ...frictionKinds,
  "receipt_item",
  "undo",
  invalidToolInputKind,
] as const;

const daysBeforeThisWeek = (frictionCountsWeeks - 1) * 7;

export const frictionCountsQuery = (dataset: string) =>
  [
    "SELECT index1 AS owner_id,",
    "toStartOfWeek(timestamp) AS week,",
    "blob1 AS kind, blob2 AS result,",
    `if(blob1 = '${invalidToolInputKind}', blob4, blob3) AS path,`,
    "SUM(_sample_interval) AS points",
    `FROM ${dataset}`,
    `WHERE timestamp >= toStartOfWeek(NOW() - INTERVAL '${daysBeforeThisWeek}' DAY)`,
    `AND blob1 IN (${countedKinds.map((kind) => `'${kind}'`).join(", ")})`,
    "GROUP BY owner_id, week, kind, result, path",
  ].join(" ");

const FrictionCountsRowSchema = Schema.Struct({
  owner_id: Schema.String,
  week: Schema.String,
  kind: Schema.Literals(countedKinds),
  result: Schema.String,
  path: Schema.String,
  points: QueriedCount,
});

type FrictionCountsRow = typeof FrictionCountsRowSchema.Type;

export type FrictionCountsResult = OperatorMetricRead<
  readonly FrictionCountsRow[]
>;

export const readFrictionCounts = (
  configured: OperatorMetricSourceResult
): Effect.Effect<FrictionCountsResult> =>
  readOperatorMetric(configured, {
    sqlOf: frictionCountsQuery,
    rowSchema: FrictionCountsRowSchema,
  });

const dateLength = "YYYY-MM-DD".length;

const tapPath: ApprovalAnswerPath = "button";

const approvedResult: ApprovalAnswerResult = "approved";

const pointsOf = (rows: readonly FrictionCountsRow[]) =>
  rows.reduce((total, { points }) => total + points, 0);

const tapSummaryOf = (rows: readonly FrictionCountsRow[]) => {
  const taps = rows.filter(
    ({ kind, path }) => kind === "approval_answer" && path === tapPath
  );
  const tapCount = pointsOf(taps);
  if (tapCount === 0) {
    return "0 Approval taps";
  }
  const approved = pointsOf(
    taps.filter(({ result }) => result === approvedResult)
  );
  return `${tapCount} Approval taps, ${((approved / tapCount) * 100).toFixed(1)}% approved`;
};

const countOf = ({ result, path, points }: FrictionCountsRow) =>
  path === "" ? `${result} ${points}` : `${result} by ${path} ${points}`;

const kindLinesOf = (rows: readonly FrictionCountsRow[]) =>
  countedKinds.flatMap((kind) => {
    const counts = rows
      .filter((row) => row.kind === kind)
      .map(countOf)
      .toSorted();
    return counts.length === 0 ? [] : [`    ${kind}: ${counts.join(", ")}`];
  });

const ownerWeekOf = ({ week, owner_id }: FrictionCountsRow) =>
  `week of ${week.slice(0, dateLength)}, Owner ${owner_id}`;

const newestWeekFirst = (left: FrictionCountsRow, right: FrictionCountsRow) =>
  right.week.localeCompare(left.week) ||
  left.owner_id.localeCompare(right.owner_id);

const ownerWeekLinesOf = (rows: readonly FrictionCountsRow[]) => {
  const groups = Map.groupBy(rows.toSorted(newestWeekFirst), ownerWeekOf);
  return [...groups].flatMap(([ownerWeek, group]) => [
    `  ${ownerWeek}: ${tapSummaryOf(group)}`,
    ...kindLinesOf(group),
  ]);
};

export const frictionCountsLines = (
  result: Exclude<FrictionCountsResult, { readonly _tag: "NotConfigured" }>
) => {
  if (result._tag === "Unreadable") {
    return [`  problem  ${unreadableMetricLabel(result.reason)}`];
  }
  return result.rows.length === 0
    ? ["  no friction data points"]
    : ownerWeekLinesOf(result.rows);
};
