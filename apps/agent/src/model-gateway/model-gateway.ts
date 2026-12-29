import { isStepCount, ToolLoopAgent, wrapLanguageModel } from "ai";
import type { LanguageModelUsage, ModelMessage } from "ai";
import { Clock, Context, Effect, Layer, Schedule } from "effect";

import {
  aiSdkToolsOf,
  blockedCallReachingTheGate,
  inputChoicesOf,
  toolApprovalOf,
} from "./ai-sdk-calls.ts";
import type { RunHostEffect } from "./ai-sdk-calls.ts";
import { messagesReadOnce } from "./messages-read-once.ts";
import { ModelCallFailed } from "./model-call-failed.ts";
import {
  ModelAttempts,
  ModelAttemptTimeout,
  ModelRetryDelay,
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
import { noToolHost } from "./tool-host.ts";
import type { StepEnd, ToolDeclaration, ToolHost } from "./tool-host.ts";
import { sumUsage, UsageLedger } from "./usage-ledger.ts";
import type { Usage } from "./usage-ledger.ts";

export interface ModelRequest {
  readonly task: ModelTask;
  readonly eventId?: string;
  readonly system: string;
  readonly messages: readonly ModelMessage[];
  readonly toolHost?: ToolHost;
  readonly stepLimit: number;
  readonly deadlineAtMillis?: number;
  readonly maxOutputTokens?: number;
  readonly messagesReadOnce?: boolean;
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

interface ModelCallObserver {
  readonly attempts: number;
  readonly attemptTimeoutMillis: number;
  readonly firstRetryDelayMillis: number;
  readonly millisLeftInTurn: () => number | undefined;
  readonly onCallStarted: () => void;
  readonly onCallFailed: (cause: unknown) => void;
}

interface AgentRun {
  readonly host: ToolHost;
  readonly declarations: readonly ToolDeclaration[];
  readonly runPromise: RunHostEffect;
  readonly stopsTurn: () => Promise<boolean>;
  readonly modelCalls: ModelCallObserver;
}

const toolLoopAgentOf = (
  route: ResolvedRoute,
  request: ModelRequest,
  { host, declarations, runPromise, stopsTurn, modelCalls }: AgentRun
) =>
  new ToolLoopAgent({
    model: retryingModelCalls(route.model, modelCalls),
    instructions: request.system,
    tools: aiSdkToolsOf(declarations, host, runPromise),
    toolApproval: toolApprovalOf(host, runPromise),
    repairToolCall: blockedCallReachingTheGate(declarations),
    experimental_refineToolInput: inputChoicesOf(
      declarations,
      host,
      runPromise
    ),
    stopWhen: [isStepCount(request.stepLimit), stopsTurn],
    maxRetries: 0,
    ...(request.maxOutputTokens === undefined
      ? {}
      : { maxOutputTokens: request.maxOutputTokens }),
    ...(request.messagesReadOnce === true
      ? { providerOptions: messagesReadOnce }
      : {}),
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
    attempts,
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
            times: attempts - 1,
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
  const attempts = yield* ModelAttempts;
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
      const host = request.toolHost ?? noToolHost;
      const declarations = yield* host.declarations;
      let stepEnd: Promise<StepEnd> = Promise.resolve({ stopsTurn: false });
      const clock = yield* Clock.Clock;
      let callStartedAt = clock.currentTimeMillisUnsafe();
      let failedCall: ModelErrorKind | undefined;
      const agent = toolLoopAgentOf(route, request, {
        host,
        declarations,
        runPromise,
        stopsTurn: async () => {
          const { stopsTurn } = await stepEnd;
          return stopsTurn;
        },
        modelCalls: {
          attempts,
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

      const { result, stopsTurn } = yield* Effect.tryPromise({
        try: async (abortSignal) => {
          const generated = await agent.generate({
            messages: [...request.messages],
            abortSignal,
            onStepFinish: async (step) => {
              finishedSteps.push(
                modelStepOf(step, callStartedAt, route.prices)
              );
              stepEnd = runPromise(host.endStep);
              await stepEnd;
            },
          });
          return { result: generated, ...(await stepEnd) };
        },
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
        !stopsTurn &&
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

  const pricesOf = (task: ModelTask) => provider.route(task).prices;

  const supportsToolReferences = (task: ModelTask) =>
    provider.route(task).supportsToolReferences;

  return { generate, modelIdOf, pricesOf, supportsToolReferences };
});

export class ModelGateway extends Context.Service<
  ModelGateway,
  Effect.Success<typeof makeModelGateway>
>()("ModelGateway") {
  static readonly layer = Layer.effect(ModelGateway, makeModelGateway);
}
