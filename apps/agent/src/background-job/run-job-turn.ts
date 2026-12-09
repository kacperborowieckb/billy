import { Clock, Data, Effect, Layer } from "effect";

import { ModelGateway } from "../model-gateway/model-gateway.ts";
import type { ModelUnavailable } from "../model-gateway/model-unavailable.ts";
import type { StepLimitReached } from "../model-gateway/step-limit-reached.ts";
import { remoteToolHost } from "../model-gateway/tool-host-rpc.ts";
import type { ToolHostRpc } from "../model-gateway/tool-host-rpc.ts";
import type { UsageLedger, Usage } from "../model-gateway/usage-ledger.ts";
import type {
  JobTurnEnd,
  JobTurnFailure,
  JobTurnOpening,
  JobTurnRequest,
  JobTurnRun,
} from "./job-turn.ts";
import { remoteUsageLedger } from "./remote-usage-ledger.ts";

export interface JobTurnRpc {
  readonly recordUsage: (modelId: string, usage: Usage) => PromiseLike<void>;
  readonly finish: (run: JobTurnRun) => PromiseLike<JobTurnEnd>;
}

export type RemoteJobTurnOpening =
  | Exclude<JobTurnOpening, { readonly _tag: "Run" }>
  | {
      readonly _tag: "Run";
      readonly request: JobTurnRequest;
      readonly toolHost: ToolHostRpc & Disposable;
      readonly turn: JobTurnRpc & Disposable;
    };

export interface JobPortRpc extends Disposable {
  readonly openJobTurn: (
    jobId: string,
    stepNumber: number
  ) => PromiseLike<RemoteJobTurnOpening>;
  readonly failBackgroundJob: (jobId: string) => PromiseLike<unknown>;
}

export type JobStepResult =
  | Exclude<JobTurnEnd, { readonly _tag: "Failed" }>
  | Extract<JobTurnOpening, { readonly _tag: "CostLimitReached" }>;

export class JobTurnFailed extends Data.TaggedError("JobTurnFailed")<{
  readonly reason: string;
}> {
  override get message() {
    return this.reason;
  }
}

export type JobTurnModels = Layer.Layer<ModelGateway, unknown, UsageLedger>;

const failureOf = (
  error: ModelUnavailable | StepLimitReached
): JobTurnFailure =>
  error._tag === "StepLimitReached"
    ? {
        kind: "step_limit",
        modelId: error.modelId,
        reasoningEffort: error.reasoningEffort,
        stepLimit: error.stepLimit,
        steps: error.steps,
      }
    : {
        kind: "model_unavailable",
        modelId: error.modelId,
        reasoningEffort: error.reasoningEffort,
        errorKind: error.errorKind,
        cause: String(error.cause),
        steps: error.steps,
      };

const disposeAll = (stubs: readonly Disposable[]) =>
  Effect.sync(() => {
    for (const stub of stubs) {
      stub[Symbol.dispose]();
    }
  });

const runModel = Effect.fnUntraced(function* runModel(
  request: JobTurnRequest,
  toolHost: ToolHostRpc
) {
  const startedAt = yield* Clock.currentTimeMillis;
  const latency = Clock.currentTimeMillis.pipe(
    Effect.map((now) => now - startedAt)
  );
  const gateway = yield* ModelGateway;
  return yield* gateway
    .generate({
      task: "background_job",
      system: request.system,
      messages: request.messages,
      toolHost: remoteToolHost(toolHost),
      stepLimit: request.stepLimit,
      deadlineAtMillis: startedAt + request.timeLimitMillis,
    })
    .pipe(
      Effect.flatMap((reply) =>
        latency.pipe(
          Effect.map((latencyMillis): JobTurnRun => ({
            _tag: "Replied",
            reply,
            latencyMillis,
          }))
        )
      ),
      Effect.catchTags({
        ModelUnavailable: (error) => failedRun(error, latency),
        StepLimitReached: (error) => failedRun(error, latency),
      })
    );
});

const failedRun = (
  error: ModelUnavailable | StepLimitReached,
  latency: Effect.Effect<number>
) =>
  latency.pipe(
    Effect.map((latencyMillis): JobTurnRun => ({
      _tag: "Failed",
      failure: failureOf(error),
      latencyMillis,
    }))
  );

export const runJobTurn = Effect.fnUntraced(function* runJobTurn(
  port: JobPortRpc,
  {
    jobId,
    stepNumber,
  }: { readonly jobId: string; readonly stepNumber: number },
  models: JobTurnModels
) {
  const opening = yield* Effect.promise(() =>
    Promise.resolve(port.openJobTurn(jobId, stepNumber))
  );
  if (opening._tag !== "Run") {
    return opening satisfies JobStepResult;
  }
  const { request, toolHost, turn } = opening;
  yield* Effect.addFinalizer(() => disposeAll([toolHost, turn]));
  const run = yield* runModel(request, toolHost).pipe(
    Effect.provide(
      models.pipe(
        Layer.provide(
          remoteUsageLedger((modelId, usage) =>
            turn.recordUsage(modelId, usage)
          )
        )
      )
    )
  );
  const end = yield* Effect.promise(() => Promise.resolve(turn.finish(run)));
  if (end._tag === "Failed") {
    return yield* new JobTurnFailed({ reason: end.reason });
  }
  return end satisfies JobStepResult;
}, Effect.scoped);
