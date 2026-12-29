import { Schema } from "effect";

import { ReasoningEffortSchema } from "../model-gateway/model-provider.ts";
import { ToolDefinitionSchema } from "../model-gateway/tool-definition-schema.ts";
import { MomentSchema } from "./lab-run-schema.ts";
import type { partMarks } from "./lab-values.ts";

export const VariantSchema = Schema.Struct({
  system: Schema.NullOr(Schema.String),
  changedTools: Schema.Array(ToolDefinitionSchema),
  addedTools: Schema.Array(ToolDefinitionSchema),
  removedTools: Schema.Array(Schema.String),
  modelId: Schema.NullOr(Schema.String),
  reasoningEffort: Schema.NullOr(ReasoningEffortSchema),
});

export type Variant = typeof VariantSchema.Type;

const UsdPerMillionSchema = Schema.Number.pipe(
  Schema.check(Schema.isGreaterThanOrEqualTo(0))
);

const NamedModelSchema = Schema.Struct({
  id: Schema.NonEmptyString,
  inputUsdPerMillion: UsdPerMillionSchema,
  outputUsdPerMillion: UsdPerMillionSchema,
});

export type NamedModel = typeof NamedModelSchema.Type;

const NamedMomentSchema = Schema.Struct({
  name: Schema.String,
  kind: Schema.String,
  moment: MomentSchema,
});

export type NamedMoment = typeof NamedMomentSchema.Type;

export const TryRequestSchema = Schema.Struct({
  moments: Schema.NonEmptyArray(NamedMomentSchema),
  variant: VariantSchema,
  namedModels: Schema.Array(NamedModelSchema),
  runsPerSide: Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0))),
});

export type TryRequest = typeof TryRequestSchema.Type;

export const TryIdSchema = Schema.Struct({ id: Schema.String });

const markedParts = ["system", "tools", "messages"] as const;

export type MarkedPart = (typeof markedParts)[number];

export interface InexactPart {
  readonly part: MarkedPart;
  readonly mark: (typeof partMarks)[number];
}

export interface PlannedMoment {
  readonly name: string;
  readonly inexactParts: readonly InexactPart[];
  readonly diff: string;
}

export interface TryPlan {
  readonly id: string;
  readonly runs: number;
  readonly highestModelCalls: number;
  readonly highestCostUsd: number;
  readonly moments: readonly PlannedMoment[];
}

export const trySides = ["old", "new"] as const;

export type TrySide = (typeof trySides)[number];

export interface TriedToolCall {
  readonly name: string;
  readonly input: string;
}

export interface TriedStep {
  readonly text: string;
  readonly reasoning: string;
  readonly toolCalls: readonly TriedToolCall[];
}

export interface TriedRun {
  readonly momentIndex: number;
  readonly side: TrySide;
  readonly run: number;
  readonly outcome: "answered" | "cut_off" | "reached_call_limit" | "failed";
  readonly error: string | null;
  readonly steps: readonly TriedStep[];
  readonly modelCalls: number;
  readonly inputTokens: number;
  readonly cachedInputTokens: number;
  readonly outputTokens: number;
  readonly costUsd: number | null;
}

export interface TryProgress {
  readonly state: "running" | "stopping" | "stopped" | "finished";
  readonly problem: string | null;
  readonly plannedRuns: number;
  readonly runs: readonly TriedRun[];
  readonly costUsd: number;
  readonly runsWithUnknownCost: number;
}

export interface TryModels {
  readonly isFake: boolean;
  readonly configured: readonly string[];
}

export const MomentToKeepSchema = Schema.Struct({
  name: Schema.NonEmptyString,
  note: Schema.String,
  kind: Schema.String,
  moment: MomentSchema,
  variant: Schema.NullOr(VariantSchema),
});

export type MomentToKeep = typeof MomentToKeepSchema.Type;

export const KeptMomentSchema = Schema.Struct({
  ...MomentToKeepSchema.fields,
  keptAt: Schema.String,
});

export type KeptMoment = typeof KeptMomentSchema.Type;

export interface ListedMoment {
  readonly id: string;
  readonly kept: Pick<KeptMoment, "name" | "note" | "kind" | "keptAt"> | null;
}

export interface KeptMoments {
  readonly folder: string;
  readonly moments: readonly ListedMoment[];
}
