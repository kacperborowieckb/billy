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

export const approvalTapsWeeks = 4;

const daysBeforeThisWeek = (approvalTapsWeeks - 1) * 7;

export const approvalTapsQuery = (dataset: string) =>
  [
    "SELECT index1 AS owner_id,",
    "toStartOfWeek(timestamp) AS week,",
    "blob1 AS kind, blob2 AS result, blob3 AS path,",
    "count(DISTINCT blob8) AS points",
    `FROM ${dataset}`,
    `WHERE timestamp >= toStartOfWeek(NOW() - INTERVAL '${daysBeforeThisWeek}' DAY)`,
    `AND blob1 IN (${frictionKinds.map((kind) => `'${kind}'`).join(", ")})`,
    "GROUP BY owner_id, week, kind, result, path",
  ].join(" ");

const ApprovalTapsRowSchema = Schema.Struct({
  owner_id: Schema.String,
  week: Schema.String,
  kind: Schema.Literals(frictionKinds),
  result: Schema.String,
  path: Schema.String,
  points: QueriedCount,
});

type ApprovalTapsRow = typeof ApprovalTapsRowSchema.Type;

export type ApprovalTapsResult = OperatorMetricRead<readonly ApprovalTapsRow[]>;

export const readApprovalTaps = (
  configured: OperatorMetricSourceResult
): Effect.Effect<ApprovalTapsResult> =>
  readOperatorMetric(configured, {
    sqlOf: approvalTapsQuery,
    rowSchema: ApprovalTapsRowSchema,
  });

const dateLength = "YYYY-MM-DD".length;

const tapPath: ApprovalAnswerPath = "button";

const approvedResult: ApprovalAnswerResult = "approved";

const pointsOf = (rows: readonly ApprovalTapsRow[]) =>
  rows.reduce((total, { points }) => total + points, 0);

const tapSummaryOf = (rows: readonly ApprovalTapsRow[]) => {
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

const kindLinesOf = (rows: readonly ApprovalTapsRow[]) =>
  frictionKinds.flatMap((kind) => {
    const counts = rows
      .filter((row) => row.kind === kind)
      .map(({ result, path, points }) => `${result} by ${path} ${points}`)
      .toSorted();
    return counts.length === 0 ? [] : [`    ${kind}: ${counts.join(", ")}`];
  });

const ownerWeekOf = ({ week, owner_id }: ApprovalTapsRow) =>
  `week of ${week.slice(0, dateLength)}, Owner ${owner_id}`;

const newestWeekFirst = (left: ApprovalTapsRow, right: ApprovalTapsRow) =>
  right.week.localeCompare(left.week) ||
  left.owner_id.localeCompare(right.owner_id);

const ownerWeekLinesOf = (rows: readonly ApprovalTapsRow[]) => {
  const groups = Map.groupBy(rows.toSorted(newestWeekFirst), ownerWeekOf);
  return [...groups].flatMap(([ownerWeek, group]) => [
    `  ${ownerWeek}: ${tapSummaryOf(group)}`,
    ...kindLinesOf(group),
  ]);
};

export const approvalTapsLines = (
  result: Exclude<ApprovalTapsResult, { readonly _tag: "NotConfigured" }>
) => {
  if (result._tag === "Unreadable") {
    return [`  problem  ${unreadableMetricLabel(result.reason)}`];
  }
  return result.rows.length === 0
    ? ["  no Approval answers and no calls without a tap"]
    : ownerWeekLinesOf(result.rows);
};
