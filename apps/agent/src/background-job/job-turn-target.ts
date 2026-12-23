import type { ModelMessage } from "ai";
import { RpcTarget } from "cloudflare:workers";
import type { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { RunHostEffect } from "../model-gateway/ai-sdk-calls.ts";
import type { ModelErrorKind } from "../model-gateway/model-error-kind.ts";
import type { ModelReply } from "../model-gateway/model-gateway.ts";
import type {
  ModelTask,
  ReasoningEffort,
} from "../model-gateway/model-provider.ts";
import type { ModelStep } from "../model-gateway/model-step.ts";
import type { ToolHostTarget } from "../model-gateway/tool-host-rpc.ts";
import type { Usage } from "../model-gateway/usage-ledger.ts";

export interface JobTurnStart {
  readonly jobId: string;
  readonly stepNumber: number;
  readonly behavior: BehaviorConfig;
  readonly onMessageWaits: () => void;
}

export interface JobTurnRequest {
  readonly task: Extract<ModelTask, "background_job" | "goal_job">;
  readonly system: string;
  readonly messages: readonly ModelMessage[];
  readonly stepLimit: number;
  readonly deadlineAtMillis: number;
  readonly maxOutputTokens?: number;
  readonly textThatAsksForEnding?: string;
}

export type JobTurnFailure =
  | {
      readonly kind: "step_limit";
      readonly modelId: string;
      readonly reasoningEffort: ReasoningEffort;
      readonly stepLimit: number;
      readonly steps: readonly ModelStep[];
    }
  | {
      readonly kind: "model_unavailable";
      readonly modelId: string;
      readonly reasoningEffort: ReasoningEffort;
      readonly errorKind: ModelErrorKind;
      readonly cause: string;
      readonly steps: readonly ModelStep[];
    };

export type JobTurnRun =
  | {
      readonly _tag: "Replied";
      readonly reply: ModelReply;
      readonly latencyMillis: number;
    }
  | {
      readonly _tag: "Failed";
      readonly failure: JobTurnFailure;
      readonly latencyMillis: number;
    };

export type JobTurnEnd =
  | { readonly _tag: "Continued" }
  | { readonly _tag: "WaitsForOwner" }
  | { readonly _tag: "JobWaits" }
  | { readonly _tag: "Finished" }
  | { readonly _tag: "OwnWorkPaused" }
  | { readonly _tag: "Ended" }
  | { readonly _tag: "Failed"; readonly reason: string };

export interface JobTurnSession {
  readonly recordUsage: (modelId: string, usage: Usage) => Effect.Effect<void>;
  readonly finish: (run: JobTurnRun) => Effect.Effect<JobTurnEnd>;
}

export class JobTurnTarget extends RpcTarget {
  private readonly session: JobTurnSession;
  private readonly runPromise: RunHostEffect;

  constructor(session: JobTurnSession, runPromise: RunHostEffect) {
    super();
    this.session = session;
    this.runPromise = runPromise;
  }

  recordUsage(modelId: string, usage: Usage) {
    return this.runPromise(this.session.recordUsage(modelId, usage));
  }

  finish(run: JobTurnRun) {
    return this.runPromise(this.session.finish(run));
  }
}

export type JobTurnOpening =
  | {
      readonly _tag: "Run";
      readonly request: JobTurnRequest;
      readonly toolHost: ToolHostTarget;
      readonly turn: JobTurnTarget;
    }
  | { readonly _tag: "Continued" }
  | { readonly _tag: "WaitsForOwner" }
  | { readonly _tag: "JobWaits" }
  | { readonly _tag: "Ended" }
  | { readonly _tag: "CostLimitReached"; readonly resetsAt: string }
  | { readonly _tag: "JobLimitReached" }
  | { readonly _tag: "OwnWorkPaused" }
  | { readonly _tag: "WaitsForPlace" };
