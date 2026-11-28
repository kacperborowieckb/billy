import { isStepCount, ToolLoopAgent, wrapLanguageModel } from "ai";
import type { ModelMessage } from "ai";
import { Clock, Context, Effect, Layer, Schedule } from "effect";

import type { TurnTrust } from "../approval/turn-trust.ts";
import { noTools, runToolEffect } from "./agent-tool.ts";
import type { AgentTools, RunToolEffect } from "./agent-tool.ts";
import { ModelCallFailed } from "./model-call-failed.ts";
import { ModelAttemptTimeout, modelAttempts } from "./model-call-policy.ts";
import { attemptTimedOut, modelCallErrorKindOf } from "./model-error-kind.ts";
import type { ModelErrorKind } from "./model-error-kind.ts";
import { ModelProvider } from "./model-provider.ts";
import type {
  ModelTask,
  ReasoningEffort,
  ResolvedRoute,
} from "./model-provider.ts";
import {
  approvalRequestedCallsOf,
  modelStepOf,
  pendingToolCallsOf,
  reopenedCalls,
} from "./model-step-of.ts";
import type {
  ApprovalRequestedCall,
  ModelStep,
  PendingToolCall,
} from "./model-step.ts";
import { ModelUnavailable } from "./model-unavailable.ts";
import { StepLimitReached } from "./step-limit-reached.ts";
import {
  alwaysAskReview,
  approvalStatusOf,
  noAllowRuleRuns,
  toolExecutionGateOf,
  blockedCallReachingTheGate,
} from "./tool-approval.ts";
import type {
  AllowRuleRuns,
  CallReview,
  CallReviewers,
  TurnGate,
} from "./tool-approval.ts";
import { sumUsage, UsageLedger } from "./usage-ledger.ts";
import type { Usage } from "./usage-ledger.ts";

export interface ModelRequest {
  readonly task: ModelTask;
  readonly eventId?: string;
  readonly system: string;
  readonly messages: readonly ModelMessage[];
  readonly tools?: AgentTools;
  readonly trust: TurnTrust;
  readonly asksOwnerForApproval: boolean;
  readonly callReview?: CallReview;
  readonly stepLimit: number;
  readonly maxOutputTokens?: number;
}

export interface ModelReply {
  readonly modelId: string;
  readonly reasoningEffort: ReasoningEffort;
  readonly text: string;
  readonly usage: Usage;
  readonly steps: readonly ModelStep[];
  readonly endedWith: readonly PendingToolCall[];
  readonly awaitingApproval: readonly ApprovalRequestedCall[];
  readonly reachedOutputLimit: boolean;
}

const firstRetryDelay = "1 second";

const aiSdkToolsOf = (
  tools: AgentTools,
  turnGate: TurnGate,
  { runTool, allowRuleRuns }: AgentRun
) =>
  Object.fromEntries(
    Object.entries(tools).map(([name, agentTool]) => [
      name,
      agentTool.toAiSdkTool(
        runTool,
        toolExecutionGateOf(agentTool, { turnGate, allowRuleRuns })
      ),
    ])
  );

interface ModelCallObserver {
  readonly attemptTimeoutMillis: number;
  readonly onCallStarted: () => void;
  readonly onCallFailed: (cause: unknown) => void;
}

interface AgentRun {
  readonly runTool: RunToolEffect;
  readonly reviewers: CallReviewers;
  readonly allowRuleRuns: AllowRuleRuns;
  readonly modelCalls: ModelCallObserver;
}

const toolLoopAgentOf = (
  route: ResolvedRoute,
  request: ModelRequest,
  run: AgentRun
) =>
  new ToolLoopAgent({
    model: retryingModelCalls(route.model, run.modelCalls),
    instructions: request.system,
    tools: aiSdkToolsOf(request.tools ?? noTools, request, run),
    toolApproval: approvalStatusOf(request.tools ?? noTools, {
      turnGate: request,
      reviewers: run.reviewers,
      allowRuleRuns: run.allowRuleRuns,
    }),
    repairToolCall: blockedCallReachingTheGate(request.tools ?? noTools),
    stopWhen: [
      isStepCount(request.stepLimit),
      () => request.callReview?.stopsTurn() === true,
      () => run.allowRuleRuns.endedBeforeRun.size > 0,
    ],
    maxRetries: 0,
    ...(request.maxOutputTokens === undefined
      ? {}
      : { maxOutputTokens: request.maxOutputTokens }),
  });

const retryingModelCalls = (
  model: ResolvedRoute["model"],
  { attemptTimeoutMillis, onCallStarted, onCallFailed }: ModelCallObserver
): ResolvedRoute["model"] =>
  wrapLanguageModel({
    model,
    middleware: {
      wrapGenerate: async ({ params }) => {
        const attempt = Effect.tryPromise({
          try: (abortSignal) => {
            onCallStarted();
            return model.doGenerate({ ...params, abortSignal });
          },
          catch: (cause) => new ModelCallFailed({ cause }),
        }).pipe(
          Effect.timeoutOrElse({
            duration: `${attemptTimeoutMillis} millis`,
            orElse: () =>
              Effect.fail(new ModelCallFailed({ cause: attemptTimedOut })),
          }),
          Effect.retry({
            times: modelAttempts - 1,
            schedule: Schedule.exponential(firstRetryDelay),
          })
        );
        const outcome = await Effect.runPromise(
          attempt.pipe(
            Effect.map((result) => ({ _tag: "Succeeded", result }) as const),
            Effect.catchTag("ModelCallFailed", (failure) =>
              Effect.succeed({ _tag: "Failed", cause: failure.cause } as const)
            )
          ),
          { signal: params.abortSignal }
        );
        if (outcome._tag === "Failed") {
          onCallFailed(outcome.cause);
          throw outcome.cause;
        }
        return outcome.result;
      },
    },
  });

const replyOf = (
  route: ResolvedRoute,
  text: string,
  steps: readonly ModelStep[]
): Omit<
  ModelReply,
  "endedWith" | "awaitingApproval" | "reachedOutputLimit"
> => ({
  modelId: route.model.modelId,
  reasoningEffort: route.reasoningEffort,
  text,
  usage: sumUsage(steps.map((step) => step.usage)),
  steps,
});

const makeModelGateway = Effect.gen(function* makeModelGatewayEffect() {
  const provider = yield* ModelProvider;
  const ledger = yield* UsageLedger;
  const attemptTimeoutMillis = yield* ModelAttemptTimeout;

  const recordUsage = (
    request: ModelRequest,
    modelId: string,
    steps: readonly ModelStep[]
  ) =>
    Effect.forEach(
      steps,
      (step) => ledger.record(request, modelId, step.usage),
      { discard: true }
    );

  const generate = (request: ModelRequest) =>
    Effect.gen(function* generateEffect() {
      const route = provider.route(request.task);
      const { modelId } = route.model;
      const { reasoningEffort } = route;
      const runPromise = Effect.runPromiseWith(yield* Effect.context<never>());
      const runTool = runToolEffect(runPromise);
      const clock = yield* Clock.Clock;
      let callStartedAt = clock.currentTimeMillisUnsafe();
      const callReview = request.callReview ?? alwaysAskReview;
      const allowRuleRuns = noAllowRuleRuns();
      let failedCall: ModelErrorKind | undefined;
      const agent = toolLoopAgentOf(route, request, {
        runTool,
        reviewers: {
          verdictOf: (call) => runPromise(callReview.verdictOf(call)),
          allowingRuleOf: (call, subject) =>
            runPromise(callReview.allowingRuleOf(call, subject)),
        },
        allowRuleRuns,
        modelCalls: {
          attemptTimeoutMillis,
          onCallStarted: () => {
            failedCall = undefined;
            callStartedAt = clock.currentTimeMillisUnsafe();
          },
          onCallFailed: (cause) => {
            failedCall = modelCallErrorKindOf(cause);
          },
        },
      });
      const finishedSteps: ModelStep[] = [];

      const result = yield* Effect.tryPromise({
        try: (abortSignal) =>
          agent.generate({
            messages: [...request.messages],
            abortSignal,
            onStepFinish: (step) => {
              finishedSteps.push(modelStepOf(step, callStartedAt));
              request.trust.readToolResults(step.toolResults);
            },
          }),
        catch: (cause) =>
          new ModelUnavailable({
            modelId,
            reasoningEffort,
            cause,
            errorKind: failedCall ?? { kind: "model_error" },
            steps: [...finishedSteps],
          }),
      }).pipe(
        Effect.tapError((error) => recordUsage(request, modelId, error.steps))
      );

      const { endedBeforeRun } = allowRuleRuns;
      const steps = reopenedCalls(finishedSteps, endedBeforeRun);
      yield* recordUsage(request, modelId, steps);

      const lastStep = result.steps.at(-1);
      const endedWith =
        lastStep === undefined ? [] : pendingToolCallsOf(lastStep);
      const awaitingApproval =
        lastStep === undefined
          ? []
          : approvalRequestedCallsOf(lastStep, endedBeforeRun);
      if (
        !callReview.stopsTurn() &&
        lastStep?.finishReason === "tool-calls" &&
        endedWith.length === 0 &&
        awaitingApproval.length === 0
      ) {
        return yield* new StepLimitReached({
          modelId,
          reasoningEffort,
          stepLimit: request.stepLimit,
          steps,
        });
      }
      return {
        ...replyOf(route, result.text, steps),
        endedWith,
        awaitingApproval,
        reachedOutputLimit: lastStep?.finishReason === "length",
      } satisfies ModelReply;
    });

  const modelIdOf = (task: ModelTask) => provider.route(task).model.modelId;

  return { generate, modelIdOf };
});

export class ModelGateway extends Context.Service<
  ModelGateway,
  Effect.Success<typeof makeModelGateway>
>()("ModelGateway") {
  static readonly layer = Layer.effect(ModelGateway, makeModelGateway);
}
