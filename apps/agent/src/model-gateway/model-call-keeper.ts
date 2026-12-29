import type { ModelMessage } from "ai";
import { Context, Effect } from "effect";

import type { ModelErrorKind } from "./model-error-kind.ts";
import type { ModelTask, ReasoningEffort } from "./model-provider.ts";
import type { ModelStep } from "./model-step.ts";
import type { ToolDefinition } from "./tool-definition-schema.ts";

export const modelCallEnds = [
  "answered",
  "failed",
  "step_limit",
  "stopped",
] as const;

export type ModelCallEnd = (typeof modelCallEnds)[number];

export interface TracedForm {
  readonly messages: readonly ModelMessage[];
  readonly responseOf: (message: ModelMessage) => ModelMessage;
}

export interface SentModelCall {
  readonly task: ModelTask;
  readonly eventId?: string | undefined;
  readonly system: string;
  readonly messages: readonly ModelMessage[];
  readonly tracedForm?: TracedForm | undefined;
  readonly toolDefinitions: readonly ToolDefinition[];
  readonly modelId: string;
  readonly reasoningEffort: ReasoningEffort;
  readonly maxOutputTokens?: number | undefined;
  readonly messagesReadOnce?: boolean | undefined;
  readonly startedAtMillis: number;
  readonly endedAtMillis: number;
  readonly end: ModelCallEnd;
  readonly failureKind?: ModelErrorKind["kind"] | undefined;
  readonly steps: readonly ModelStep[];
}

export type KeepModelCall = (call: SentModelCall) => Effect.Effect<void>;

export const ModelCallKeeper = Context.Reference<KeepModelCall>(
  "ModelCallKeeper",
  { defaultValue: () => () => Effect.void }
);
