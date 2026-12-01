import { Effect, Schema } from "effect";

import { turnModelTasks } from "../src/personal-agent/storage-values.ts";
import {
  cacheLifetimeMinutes,
  noPlannedMiss,
} from "../src/tracing/hit-rate-values.ts";
import {
  QueriedCount,
  readOperatorMetric,
  unreadableMetricLabel,
} from "./operator-metric-query.ts";
import type {
  OperatorMetricRead,
  OperatorMetricSourceResult,
} from "./operator-metric-query.ts";

export const hitRateWindowHours = 24;

export const stepGroups = [
  {
    name: "in_turn",
    label: "Step 2 and later",
    limit: 0.9,
  },
  {
    name: "cross_turn",
    label: `Step 1 inside ${cacheLifetimeMinutes} minutes`,
    limit: 0.8,
  },
] as const;

type StepGroupName = (typeof stepGroups)[number]["name"];

export interface StepGroupTokens {
  readonly inputTokens: number;
  readonly cachedTokens: number;
}

export type HitRateResult =
  | { readonly _tag: "NotConfigured" }
  | { readonly _tag: "Unreadable"; readonly reason: string }
  | {
      readonly _tag: "Measured";
      readonly groups: Readonly<Record<StepGroupName, StepGroupTokens>>;
    };

export interface HitRateFinding {
  readonly ok: boolean;
  readonly label: string;
}

export const hitRateQuery = (dataset: string) =>
  [
    "SELECT if(double6 >= 2, 'in_turn', 'cross_turn') AS step_group,",
    "SUM(_sample_interval * double2) AS input_tokens,",
    "SUM(_sample_interval * double5) AS cached_tokens",
    `FROM ${dataset}`,
    `WHERE timestamp > NOW() - INTERVAL '${hitRateWindowHours}' HOUR`,
    "AND blob1 = 'model_step'",
    `AND blob6 IN (${turnModelTasks.map((task) => `'${task}'`).join(", ")})`,
    `AND blob2 = '${noPlannedMiss}'`,
    `AND (double6 >= 2 OR (double9 >= 0 AND double9 <= ${cacheLifetimeMinutes}))`,
    "GROUP BY step_group",
  ].join(" ");

const HitRateRowSchema = Schema.Struct({
  step_group: Schema.Literals(["in_turn", "cross_turn"]),
  input_tokens: QueriedCount,
  cached_tokens: QueriedCount,
});

const noTokens: StepGroupTokens = { inputTokens: 0, cachedTokens: 0 };

const measuredOf = (
  rows: readonly (typeof HitRateRowSchema.Type)[]
): HitRateResult => {
  const tokensOf = (name: StepGroupName): StepGroupTokens => {
    const row = rows.find((candidate) => candidate.step_group === name);
    return row === undefined
      ? noTokens
      : { inputTokens: row.input_tokens, cachedTokens: row.cached_tokens };
  };
  return {
    _tag: "Measured",
    groups: {
      in_turn: tokensOf("in_turn"),
      cross_turn: tokensOf("cross_turn"),
    },
  };
};

const hitRateOfRead = (
  read: OperatorMetricRead<readonly (typeof HitRateRowSchema.Type)[]>
): HitRateResult => (read._tag === "Read" ? measuredOf(read.rows) : read);

export const readHitRate = (
  configured: OperatorMetricSourceResult
): Effect.Effect<HitRateResult> =>
  readOperatorMetric(configured, {
    sqlOf: hitRateQuery,
    rowSchema: HitRateRowSchema,
  }).pipe(Effect.map(hitRateOfRead));

const percent = (ratio: number) => `${(ratio * 100).toFixed(1)}%`;

export const hitRateFindings = (
  result: HitRateResult
): readonly HitRateFinding[] => {
  if (result._tag === "NotConfigured") {
    return [];
  }
  if (result._tag === "Unreadable") {
    return [
      {
        ok: false,
        label: unreadableMetricLabel(result.reason),
      },
    ];
  }
  return stepGroups.map(({ name, label, limit }) => {
    const { inputTokens, cachedTokens } = result.groups[name];
    if (inputTokens === 0) {
      return { ok: true, label: `${label}: no calls` };
    }
    const hitRate = cachedTokens / inputTokens;
    return {
      ok: hitRate >= limit,
      label: `${label}: ${percent(hitRate)} of ${inputTokens} input tokens (limit ${percent(limit)})`,
    };
  });
};
