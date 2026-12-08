import { isStepCount, ToolLoopAgent, wrapLanguageModel } from "ai";
import type { LanguageModelUsage, ModelMessage } from "ai";
import { Clock, Context, Effect, Layer, Schedule } from "effect";

import type { ApprovalMode } from "../approval/tool-gate.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import { noTools, runToolEffect } from "./agent-tool.ts";
import type { AgentTools, RunToolEffect } from "./agent-tool.ts";
import type { DeniedRunObserver } from "./denied-run.ts";
import { ModelCallFailed } from "./model-call-failed.ts";
import {
  ModelAttemptTimeout,
  ModelRetryDelay,
  modelAttempts,
} from "./model-call-policy.ts";
import {
  attemptTimedOut,
  modelCallErrorKindOf,
  turnTimeLimitReached,
} from "./model-error-kind.ts";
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
  toolInputGateOf,
  blockedCallReachingTheGate,
} from "./tool-approval.ts";
import type {
  CallReview,
  DeniedCallObserver,
  TurnGate,
  UntappedCallObserver,
} from "./tool-approval.ts";
import type { UntappedRunObserver } from "./untapped-run.ts";
import { sumUsage, UsageLedger } from "./usage-ledger.ts";
import type { Usage } from "./usage-ledger.ts";
import type { ValueSourceLog } from "./value-source-log.ts";

export interface ModelRequest {
  readonly task: ModelTask;
  readonly eventId?: string;
  readonly system: string;
  readonly messages: readonly ModelMessage[];
  readonly tools?: AgentTools;
  readonly trust: TurnTrust;
  readonly approvalMode: ApprovalMode;
  readonly callReview?: CallReview;
  readonly ranWithoutTap?: UntappedCallObserver;
  readonly deniedCall?: DeniedCallObserver;
  readonly valueSourceLog?: ValueSourceLog;
  readonly stepLimit: number;
  readonly deadlineAtMillis?: number;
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
  readonly textTokensApartFromReasoning: number | undefined;
}

const untappedRunObserverOf = (
  toolName: string,
  { ranWithoutTap }: TurnGate
): UntappedRunObserver | undefined =>
  ranWithoutTap === undefined
    ? undefined
    : (run) => ranWithoutTap({ ...run, toolName });

const deniedRunObserverOf = (
  toolName: string,
  { deniedCall }: TurnGate
): DeniedRunObserver | undefined =>
  deniedCall === undefined
    ? undefined
    : (run) => deniedCall({ ...run, toolName });

const aiSdkToolsOf = (
  tools: AgentTools,
  turnGate: TurnGate,
  runTool: RunToolEffect
) =>
  Object.fromEntries(
    Object.entries(tools).map(([name, agentTool]) => [
      name,
      agentTool.toAiSdkTool(runTool, toolInputGateOf(agentTool, turnGate), {
        ranWithoutTap: untappedRunObserverOf(name, turnGate),
        denied: deniedRunObserverOf(name, turnGate),
        turnIsUntrusted: () => turnGate.trust.current() === "untrusted",
      }),
    ])
  );

const chosenInputsOf = (tools: AgentTools, runTool: RunToolEffect) =>
  Object.fromEntries(
    Object.entries(tools).flatMap(([name, { chosenInputOf }]) =>
      chosenInputOf === undefined
        ? []
        : [[name, (input: unknown) => runTool(chosenInputOf(input))]]
    )
  );

interface ModelCallObserver {
  readonly attemptTimeoutMillis: number;
  readonly firstRetryDelayMillis: number;
  readonly millisLeftInTurn: () => number | undefined;
  readonly onCallStarted: () => void;
  readonly onCallFailed: (cause: unknown) => void;
}

interface AgentRun {
  readonly runTool: RunToolEffect;
  readonly callReview: CallReview;
  readonly runPromise: <Output>(
    effect: Effect.Effect<Output>
  ) => Promise<Output>;
  readonly modelCalls: ModelCallObserver;
}

const toolLoopAgentOf = (
  route: ResolvedRoute,
  request: ModelRequest,
  { runTool, callReview, runPromise, modelCalls }: AgentRun
) =>
  new ToolLoopAgent({
    model: retryingModelCalls(route.model, modelCalls),
    instructions: request.system,
    tools: aiSdkToolsOf(request.tools ?? noTools, request, runTool),
    toolApproval: approvalStatusOf(request.tools ?? noTools, request, {
      callReview,
      runPromise,
    }),
    repairToolCall: blockedCallReachingTheGate(request.tools ?? noTools),
    experimental_refineToolInput: chosenInputsOf(
      request.tools ?? noTools,
      runTool
    ),
    stopWhen: [
      isStepCount(request.stepLimit),
      () => request.callReview?.stopsTurn() === true,
    ],
    maxRetries: 0,
    ...(request.maxOutputTokens === undefined
      ? {}
      : { maxOutputTokens: request.maxOutputTokens }),
  });

const turnLimited = <Value>(
  attempt: Effect.Effect<Value, ModelCallFailed>,
  millisLeft: number | undefined,
  timeLimited: ModelCallFailed
) => {
  if (millisLeft === undefined) {
    return attempt;
  }
  if (millisLeft <= 0) {
    return Effect.fail(timeLimited);
  }
  return attempt.pipe(
    Effect.timeoutOrElse({
      duration: `${millisLeft} millis`,
      orElse: () => Effect.fail(timeLimited),
    })
  );
};

const retryingModelCalls = (
  model: ResolvedRoute["model"],
  {
    attemptTimeoutMillis,
    firstRetryDelayMillis,
    millisLeftInTurn,
    onCallStarted,
    onCallFailed,
  }: ModelCallObserver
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
            schedule: Schedule.exponential(`${firstRetryDelayMillis} millis`),
          })
        );
        const turnTimeLimited = new ModelCallFailed({
          cause: turnTimeLimitReached,
        });
        const withinTurnLimit = turnLimited(
          attempt,
          millisLeftInTurn(),
          turnTimeLimited
        );
        const outcome = await Effect.runPromise(
          withinTurnLimit.pipe(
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

const textTokensApartFromReasoningOf = ({
  outputTokenDetails: { textTokens = 0, reasoningTokens = 0 },
}: LanguageModelUsage) =>
  textTokens > 0 && reasoningTokens > 0 ? textTokens : undefined;

const replyOf = (
  route: ResolvedRoute,
  text: string,
  steps: readonly ModelStep[]
): Pick<
  ModelReply,
  "modelId" | "reasoningEffort" | "text" | "usage" | "steps"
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
  const firstRetryDelayMillis = yield* ModelRetryDelay;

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
      let failedCall: ModelErrorKind | undefined;
      const agent = toolLoopAgentOf(route, request, {
        runTool,
        callReview,
        runPromise,
        modelCalls: {
          attemptTimeoutMillis,
          firstRetryDelayMillis,
          millisLeftInTurn: () =>
            request.deadlineAtMillis === undefined
              ? undefined
              : request.deadlineAtMillis - clock.currentTimeMillisUnsafe(),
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
              finishedSteps.push(
                modelStepOf(step, callStartedAt, route.prices)
              );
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

      const steps: readonly ModelStep[] = [...finishedSteps];
      yield* recordUsage(request, modelId, steps);

      const lastStep = result.steps.at(-1);
      const endedWith =
        lastStep === undefined ? [] : pendingToolCallsOf(lastStep);
      const awaitingApproval =
        lastStep === undefined ? [] : approvalRequestedCallsOf(lastStep);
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
        textTokensApartFromReasoning:
          lastStep === undefined
            ? undefined
            : textTokensApartFromReasoningOf(lastStep.usage),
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
