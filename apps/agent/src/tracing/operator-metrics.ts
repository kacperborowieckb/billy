import { Context, Effect, Layer } from "effect";

import type { CallClass } from "../approval/call-class.ts";
import type { UntappedPath } from "../approval/untapped-path.ts";
import type { Usage } from "../model-gateway/usage-ledger.ts";
import type { NightReviewResult } from "../night-review/night-review-values.ts";
import type { OwnerId } from "../owner-id.ts";
import { proactiveOutcomes } from "../personal-agent/storage-values.ts";
import type {
  FailureKind,
  OutcomeKind,
  PlannedMiss,
  SessionTask,
} from "../personal-agent/storage-values.ts";
import type { receiptCases } from "../receipt/receipt.ts";
import type { StyleNotSavedCause } from "../style-writer/style-learning-output.ts";
import { frictionKinds } from "./friction-values.ts";
import type {
  ApprovalAnswerPath,
  ApprovalAnswerResult,
  DenyCode,
} from "./friction-values.ts";
import { noEarlierCallMinutes, noPlannedMiss } from "./hit-rate-values.ts";

export const turnMetricResults = [
  "replied",
  "reacted",
  "silent",
  "model_failed",
  "send_failed",
  "superseded",
] as const;

export type TurnMetricResult = (typeof turnMetricResults)[number];

export const reminderMetricResults = [
  "delivered",
  "delivery_failed",
  "skipped",
] as const;

export const skipMetricResults = [
  "daily_cost_budget_spent",
  "owner_cost_limit",
] as const;

export const ownerCostLimitMetricResults = ["reached", "warned"] as const;

export const proactiveMetricResults = ["sent", "folded", "skipped"] as const;

export const outcomeMetricResults = proactiveOutcomes;

export const refusalReasons = [
  "bad_secret_token",
  "unknown_sender",
  "owner_not_active",
  "bad_device_secret",
  "pairing_code_refused",
  "owner_proof_refused",
  "rate_limited",
] as const;

export interface ModelStepMetric {
  readonly kind: "model_step";
  readonly ownerId: OwnerId;
  readonly eventId: string;
  readonly task: SessionTask;
  readonly modelId: string;
  readonly stepNumber: number;
  readonly usage: Usage;
  readonly minutesSinceEarlierCall: number | undefined;
  readonly plannedMiss: PlannedMiss | undefined;
}

interface FrictionFields {
  readonly ownerId: OwnerId;
  readonly eventId: string;
  readonly tool: string;
  readonly connection: string;
  readonly callClass: CallClass | undefined;
}

export interface ApprovalAnswerMetric extends FrictionFields {
  readonly kind: "approval_answer";
  readonly result: ApprovalAnswerResult;
  readonly path: ApprovalAnswerPath;
  readonly callCount?: number;
}

export interface UntappedCallMetric extends FrictionFields {
  readonly kind: "untapped_call";
  readonly result: "ran";
  readonly path: UntappedPath;
}

export interface DeniedCallMetric extends FrictionFields {
  readonly kind: "denied_call";
  readonly result: "denied";
  readonly path: DenyCode;
}

export type FrictionMetric =
  | ApprovalAnswerMetric
  | UntappedCallMetric
  | DeniedCallMetric;

export interface ReceiptItemMetric extends Omit<FrictionFields, "callClass"> {
  readonly kind: "receipt_item";
  readonly result: (typeof receiptCases)[number];
}

export interface UndoMetric extends Omit<FrictionFields, "callClass"> {
  readonly kind: "undo";
  readonly result: "undone";
}

export interface InvalidToolInputMetric extends Omit<
  FrictionFields,
  "callClass" | "connection"
> {
  readonly kind: "invalid_tool_input";
}

export interface StyleWriterRunMetric extends Omit<
  FrictionFields,
  "callClass"
> {
  readonly kind: "style_writer_run";
  readonly result: "saved" | "no_change" | StyleNotSavedCause;
}

export interface NightReviewMetric {
  readonly kind: "night_review";
  readonly ownerId: OwnerId;
  readonly eventId: string;
  readonly result: NightReviewResult;
  readonly changes: number;
  readonly labels: number;
  readonly dropped: number;
  readonly inputs: number;
}

export type OperatorMetric =
  | ModelStepMetric
  | FrictionMetric
  | {
      readonly kind: "turn";
      readonly ownerId: OwnerId;
      readonly eventId: string;
      readonly result: TurnMetricResult;
      readonly outcome: OutcomeKind | undefined;
      readonly failureKind: FailureKind | undefined;
      readonly latencyMillis: number;
      readonly modelId: string;
      readonly usage: Usage | undefined;
      readonly stepCount: number;
      readonly toolCallCount: number;
      readonly restartCount: number;
    }
  | {
      readonly kind: "reminder";
      readonly ownerId: OwnerId;
      readonly eventId: string;
      readonly result: (typeof reminderMetricResults)[number];
      readonly failureKind: FailureKind | undefined;
      readonly latencyMillis: number;
    }
  | {
      readonly kind: "scheduled_task_skipped";
      readonly ownerId: OwnerId;
      readonly eventId: string;
      readonly result: (typeof skipMetricResults)[number];
      readonly latencyMillis: number;
    }
  | {
      readonly kind: "owner_cost_limit";
      readonly ownerId: OwnerId;
      readonly eventId: string;
      readonly result: (typeof ownerCostLimitMetricResults)[number];
      readonly latencyMillis: number;
    }
  | {
      readonly kind: "proactive_message";
      readonly ownerId: OwnerId;
      readonly eventId: string;
      readonly result: (typeof proactiveMetricResults)[number];
      readonly latencyMillis: number;
    }
  | {
      readonly kind: "outcome";
      readonly ownerId: OwnerId;
      readonly eventId: string;
      readonly result: (typeof outcomeMetricResults)[number];
      readonly latencyMillis: number;
    }
  | ReceiptItemMetric
  | UndoMetric
  | StyleWriterRunMetric
  | NightReviewMetric
  | InvalidToolInputMetric
  | {
      readonly kind: "refused";
      readonly ownerId: OwnerId | undefined;
      readonly result: (typeof refusalReasons)[number];
      readonly latencyMillis: number;
    };

export const noOwnerIndex = "none";

const costBlob = (usage: Usage | undefined) => {
  if (usage === undefined) {
    return "";
  }
  return usage.costUsd === undefined ? "cost_unknown" : "cost_known";
};

const modelStepDataPointOf = (
  metric: ModelStepMetric
): AnalyticsEngineDataPoint => ({
  indexes: [metric.ownerId],
  blobs: [
    metric.kind,
    metric.plannedMiss ?? noPlannedMiss,
    metric.modelId,
    costBlob(metric.usage),
    metric.eventId,
    metric.task,
  ],
  doubles: [
    0,
    metric.usage.inputTokens ?? 0,
    metric.usage.outputTokens ?? 0,
    metric.usage.costUsd ?? 0,
    metric.usage.cachedInputTokens ?? 0,
    metric.stepNumber,
    0,
    0,
    metric.minutesSinceEarlierCall ?? noEarlierCallMinutes,
  ],
});

const nightReviewDataPointOf = (
  metric: NightReviewMetric
): AnalyticsEngineDataPoint => ({
  indexes: [metric.ownerId],
  blobs: [metric.kind, metric.result, "", "", metric.eventId],
  doubles: [metric.changes, metric.dropped, metric.inputs, metric.labels],
});

const isFrictionMetric = (metric: OperatorMetric): metric is FrictionMetric =>
  frictionKinds.some((kind) => kind === metric.kind);

interface TrustPoint extends FrictionFields {
  readonly kind: string;
  readonly result: string;
  readonly path: string;
  readonly callCount?: number;
}

const trustDataPointOf = (point: TrustPoint): AnalyticsEngineDataPoint => ({
  indexes: [point.ownerId],
  blobs: [
    point.kind,
    point.result,
    point.path,
    point.tool,
    point.eventId,
    point.connection,
    point.callClass ?? "",
  ],
  ...(point.callCount === undefined ? {} : { doubles: [point.callCount] }),
});

type TurnLevelMetric = Exclude<
  OperatorMetric,
  | ModelStepMetric
  | FrictionMetric
  | ReceiptItemMetric
  | UndoMetric
  | StyleWriterRunMetric
  | NightReviewMetric
  | InvalidToolInputMetric
>;

const outcomeAndFailureBlobs = (metric: TurnLevelMetric) => {
  if (metric.kind === "turn") {
    return [metric.outcome ?? "", metric.failureKind ?? ""];
  }
  return metric.kind === "reminder" && metric.failureKind !== undefined
    ? ["", metric.failureKind]
    : [];
};

const turnLevelDataPointOf = (
  metric: TurnLevelMetric
): AnalyticsEngineDataPoint => {
  const usage = metric.kind === "turn" ? metric.usage : undefined;
  return {
    indexes: [metric.ownerId ?? noOwnerIndex],
    blobs: [
      metric.kind,
      metric.result,
      metric.kind === "turn" ? metric.modelId : "",
      costBlob(usage),
      "eventId" in metric ? metric.eventId : "",
      ...outcomeAndFailureBlobs(metric),
    ],
    doubles: [
      metric.latencyMillis,
      usage?.inputTokens ?? 0,
      usage?.outputTokens ?? 0,
      usage?.costUsd ?? 0,
      usage?.cachedInputTokens ?? 0,
      metric.kind === "turn" ? metric.stepCount : 0,
      metric.kind === "turn" ? metric.toolCallCount : 0,
      metric.kind === "turn" ? metric.restartCount : 0,
    ],
  };
};

const dataPointOf = (metric: OperatorMetric): AnalyticsEngineDataPoint => {
  if (metric.kind === "model_step") {
    return modelStepDataPointOf(metric);
  }
  if (metric.kind === "night_review") {
    return nightReviewDataPointOf(metric);
  }
  if (isFrictionMetric(metric)) {
    return trustDataPointOf(metric);
  }
  if (metric.kind === "invalid_tool_input") {
    return trustDataPointOf({
      ...metric,
      result: "refused",
      path: "",
      connection: "",
      callClass: undefined,
    });
  }
  return metric.kind === "receipt_item" ||
    metric.kind === "undo" ||
    metric.kind === "style_writer_run"
    ? trustDataPointOf({ ...metric, path: "", callClass: undefined })
    : turnLevelDataPointOf(metric);
};

const makeOperatorMetrics = (dataset: AnalyticsEngineDataset) => ({
  record: (metric: OperatorMetric) =>
    Effect.sync(() => {
      dataset.writeDataPoint(dataPointOf(metric));
    }).pipe(
      Effect.catchCause(() =>
        Effect.logWarning("The Operator metric could not be written")
      )
    ),
});

export class OperatorMetrics extends Context.Service<
  OperatorMetrics,
  ReturnType<typeof makeOperatorMetrics>
>()("OperatorMetrics") {
  static readonly layer = (dataset: AnalyticsEngineDataset) =>
    Layer.succeed(OperatorMetrics, makeOperatorMetrics(dataset));
}
