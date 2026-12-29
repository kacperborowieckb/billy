import { Clock, Data, Effect, Layer } from "effect";

import { ModelGateway } from "../model-gateway/model-gateway.ts";
import type { ModelReply } from "../model-gateway/model-gateway.ts";
import type { ModelStep } from "../model-gateway/model-step.ts";
import type { ModelUnavailable } from "../model-gateway/model-unavailable.ts";
import { StepLimitReached } from "../model-gateway/step-limit-reached.ts";
import { remoteToolHost } from "../model-gateway/tool-host-rpc.ts";
import type { ToolHostRpc } from "../model-gateway/tool-host-rpc.ts";
import type { ToolHost } from "../model-gateway/tool-host.ts";
import type { UsageLedger, Usage } from "../model-gateway/usage-ledger.ts";
import {
  askedResultOf,
  closeLastStep,
  sameOutputFor,
  withUserMessage,
} from "../personal-agent/step-closing.ts";
import { hadInvalidInput } from "../tracing/trace-failure-code.ts";
import type { JobRunner } from "./job-runner.ts";
import type {
  JobTurnEnd,
  JobTurnFailure,
  JobTurnOpening,
  JobTurnRequest,
  JobTurnRun,
} from "./job-turn-target.ts";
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

export type OwnerWait = "Waits" | "Answered" | "Ended";

export interface JobPortRpc extends Disposable {
  readonly ownerWaitOf: (
    jobId: string,
    stepNumber: number,
    runnerId?: string
  ) => PromiseLike<OwnerWait>;
  readonly openJobTurn: (
    jobId: string,
    stepNumber: number,
    runnerId?: string
  ) => PromiseLike<RemoteJobTurnOpening>;
  readonly keepGoingWaitOf: (
    jobId: string,
    runnerId?: string
  ) => PromiseLike<OwnerWait>;
  readonly ownWorkWaitOf: (
    jobId: string,
    runnerId?: string
  ) => PromiseLike<OwnerWait>;
  readonly placeWaitOf: (
    jobId: string,
    runnerId?: string
  ) => PromiseLike<OwnerWait>;
  readonly failBackgroundJob: (
    jobId: string,
    runnerId?: string
  ) => PromiseLike<unknown>;
}

export type JobStepResult =
  | Exclude<JobTurnEnd, { readonly _tag: "Failed" }>
  | Extract<
      JobTurnOpening,
      {
        readonly _tag:
          | "CostLimitReached"
          | "JobLimitReached"
          | "OwnWorkPaused"
          | "WaitsForPlace";
      }
    >;

export class JobTurnFailed extends Data.TaggedError("JobTurnFailed")<{
  readonly reason: string;
}> {
  override get message() {
    return this.reason;
  }
}

export type JobTurnModels = Layer.Layer<ModelGateway, unknown, UsageLedger>;

const failureOf = (
  error: ModelUnavailable | StepLimitReached,
  earlier: readonly ModelStep[]
): JobTurnFailure =>
  error._tag === "StepLimitReached"
    ? {
        kind: "step_limit",
        modelId: error.modelId,
        reasoningEffort: error.reasoningEffort,
        stepLimit: error.stepLimit,
        steps: [...earlier, ...error.steps],
      }
    : {
        kind: "model_unavailable",
        modelId: error.modelId,
        reasoningEffort: error.reasoningEffort,
        errorKind: error.errorKind,
        cause: String(error.cause),
        steps: [...earlier, ...error.steps],
      };

export const endedWhileCardsWaitOutput =
  "This step did not end, because calls of it wait for the Owner's tap. Call this tool again to end the step.";

export const endedWithInvalidCallOutput =
  "This step did not end, because the input of another call of it is invalid. Correct that call, then call this tool again to end the step.";

const disposeAll = (stubs: readonly Disposable[]) =>
  Effect.sync(() => {
    for (const stub of stubs) {
      stub[Symbol.dispose]();
    }
  });

const failedRun = (
  error: ModelUnavailable | StepLimitReached,
  earlier: readonly ModelStep[],
  latency: Effect.Effect<number>
) =>
  latency.pipe(
    Effect.map((latencyMillis): JobTurnRun => ({
      _tag: "Failed",
      failure: failureOf(error, earlier),
      latencyMillis,
    }))
  );

const askedOwnerResults = (host: ToolHost, reply: ModelReply) =>
  Effect.forEach(reply.awaitingApproval, (call) =>
    host.askOwner(call).pipe(Effect.map((asked) => askedResultOf(call, asked)))
  );

const endedWithTextOnly = (reply: ModelReply) =>
  reply.awaitingApproval.length === 0 &&
  reply.endedWith.length === 0 &&
  reply.steps.at(-1)?.toolCalls.length === 0;

const endedWithInvalidCall = (reply: ModelReply) =>
  reply.endedWith.length > 0 &&
  reply.steps.at(-1)?.toolCalls.some(hadInvalidInput) === true;

const runModel = Effect.fnUntraced(function* runModel(
  request: JobTurnRequest,
  toolHost: ToolHostRpc
) {
  const startedAt = yield* Clock.currentTimeMillis;
  const latency = Clock.currentTimeMillis.pipe(
    Effect.map((now) => now - startedAt)
  );
  const gateway = yield* ModelGateway;
  const host = remoteToolHost(toolHost);
  let earlier: readonly ModelStep[] = [];
  let endingRequest = request.textThatAsksForEnding;
  for (;;) {
    const generated = yield* gateway
      .generate({
        task: request.task,
        isTracedByCaller: true,
        system: request.system,
        messages: [
          ...request.messages,
          ...earlier.flatMap((step) => step.responseMessages),
        ],
        toolHost: host,
        stepLimit: request.stepLimit - earlier.length,
        deadlineAtMillis: request.deadlineAtMillis,
      })
      .pipe(
        Effect.map((reply) => ({ _tag: "Replied", reply }) as const),
        Effect.catchTags({
          ModelUnavailable: (error) =>
            Effect.succeed({ _tag: "ModelFailed", error } as const),
          StepLimitReached: (error) =>
            Effect.succeed({ _tag: "ModelFailed", error } as const),
        })
      );
    if (generated._tag === "ModelFailed") {
      return yield* failedRun(generated.error, earlier, latency);
    }
    const { reply } = generated;
    const steps = [...earlier, ...reply.steps];
    const isWaiting = reply.awaitingApproval.length > 0;
    if (
      endingRequest !== undefined &&
      endedWithTextOnly(reply) &&
      steps.length < request.stepLimit
    ) {
      earlier = withUserMessage(steps, endingRequest);
      endingRequest = undefined;
      continue;
    }
    if (
      !isWaiting &&
      endedWithInvalidCall(reply) &&
      steps.length < request.stepLimit
    ) {
      earlier = closeLastStep(
        steps,
        sameOutputFor(reply.endedWith, endedWithInvalidCallOutput, true)
      );
      continue;
    }
    if (!isWaiting) {
      return {
        _tag: "Replied",
        reply: { ...reply, steps },
        latencyMillis: yield* latency,
      } satisfies JobTurnRun;
    }
    earlier = closeLastStep(steps, [
      ...(yield* askedOwnerResults(host, reply)),
      ...sameOutputFor(reply.endedWith, endedWhileCardsWaitOutput, true),
    ]);
    if (earlier.length >= request.stepLimit) {
      return yield* failedRun(
        new StepLimitReached({
          modelId: reply.modelId,
          reasoningEffort: reply.reasoningEffort,
          stepLimit: request.stepLimit,
          steps: [],
        }),
        earlier,
        latency
      );
    }
  }
});

export const runJobTurn = Effect.fnUntraced(function* runJobTurn(
  port: JobPortRpc,
  {
    runner,
    stepNumber,
  }: { readonly runner: JobRunner; readonly stepNumber: number },
  models: JobTurnModels
) {
  const opening = yield* Effect.promise(() =>
    Promise.resolve(port.openJobTurn(runner.jobId, stepNumber, runner.runnerId))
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
