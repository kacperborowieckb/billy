import type { ModelMessage } from "ai";
import { RpcTarget } from "cloudflare:workers";
import { Effect, Option, Schema } from "effect";

import { turnTrustGiven } from "../approval/turn-trust.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { RunHostEffect } from "../model-gateway/ai-sdk-calls.ts";
import { inProcessToolHost } from "../model-gateway/in-process-tool-host.ts";
import type { ModelErrorKind } from "../model-gateway/model-error-kind.ts";
import type { ModelReply } from "../model-gateway/model-gateway.ts";
import type { ReasoningEffort } from "../model-gateway/model-provider.ts";
import type { ModelStep } from "../model-gateway/model-step.ts";
import { ModelUnavailable } from "../model-gateway/model-unavailable.ts";
import { StepLimitReached } from "../model-gateway/step-limit-reached.ts";
import { toolHostTargetOf } from "../model-gateway/tool-host-rpc.ts";
import type { ToolHostTarget } from "../model-gateway/tool-host-rpc.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import type { Usage } from "../model-gateway/usage-ledger.ts";
import { Notes } from "../notes/notes.ts";
import { reachedCostLimit } from "../personal-agent/owner-cost-limit-gate.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import { modelTraceOf } from "../personal-agent/turn-record.ts";
import type { ModelOutcome } from "../personal-agent/turn-record.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { ChangeUndos } from "../receipt/change-undos.ts";
import { Redactor } from "../tracing/redactor.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import type { JobTurnTrace } from "../tracing/turn-trace.ts";
import { tracedMessageOf } from "../web-search/web-search-trace.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { BackgroundJob, JobTrust } from "./background-jobs.ts";
import { jobTurnMessages, jobTurnSystemText } from "./job-turn-context.ts";
import { jobTurnHost } from "./job-turn-host.ts";
import {
  FinishJobInput,
  finishJobToolName,
  jobTurnToolsOf,
  KeepWorkingInputOf,
  keepWorkingToolName,
} from "./job-turn-tools.ts";

export const jobTurnEventIdOf = (jobId: string, stepNumber: number) =>
  `${jobId}:${stepNumber}`;

export interface JobTurnRequest {
  readonly system: string;
  readonly messages: readonly ModelMessage[];
  readonly stepLimit: number;
  readonly timeLimitMillis: number;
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
  | { readonly _tag: "Finished" }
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
  | { readonly _tag: "Ended" }
  | { readonly _tag: "CostLimitReached"; readonly resetsAt: string };

export const noEndingToolReason = `The step ended with no call of ${keepWorkingToolName} or ${finishJobToolName}`;

type JobTurnEnding =
  | { readonly _tag: "Continue"; readonly notepad: string }
  | { readonly _tag: "Finish"; readonly result: string }
  | { readonly _tag: "Failed"; readonly reason: string };

const decodeJsonWith =
  <Value>(schema: Schema.Codec<Value, unknown>) =>
  (input: string) =>
    Schema.decodeUnknownOption(Schema.fromJsonString(schema))(input);

const endingOfReply = (
  reply: ModelReply,
  behavior: BehaviorConfig
): JobTurnEnding => {
  const [ended] = reply.endedWith;
  if (ended?.name === finishJobToolName) {
    return Option.match(decodeJsonWith(FinishJobInput)(ended.input), {
      onNone: () => ({ _tag: "Failed", reason: noEndingToolReason }),
      onSome: ({ result }) => ({ _tag: "Finish", result }),
    });
  }
  if (ended?.name === keepWorkingToolName) {
    return Option.match(
      decodeJsonWith(KeepWorkingInputOf(behavior.jobNotepadMaxCharacters))(
        ended.input
      ),
      {
        onNone: () => ({ _tag: "Failed", reason: noEndingToolReason }),
        onSome: ({ notepad }) => ({ _tag: "Continue", notepad }),
      }
    );
  }
  return { _tag: "Failed", reason: noEndingToolReason };
};

const modelOutcomeOf = (run: JobTurnRun): ModelOutcome => {
  if (run._tag === "Replied") {
    return { _tag: "Replied", reply: run.reply };
  }
  const { failure } = run;
  return {
    _tag: "ModelFailed",
    error:
      failure.kind === "step_limit"
        ? new StepLimitReached({
            modelId: failure.modelId,
            reasoningEffort: failure.reasoningEffort,
            stepLimit: failure.stepLimit,
            steps: failure.steps,
          })
        : new ModelUnavailable({
            modelId: failure.modelId,
            reasoningEffort: failure.reasoningEffort,
            cause: failure.cause,
            errorKind: failure.errorKind,
            steps: failure.steps,
          }),
  };
};

const failedRunReason = (run: JobTurnRun) =>
  run._tag === "Failed"
    ? `The model of the step failed: ${run.failure.kind}`
    : noEndingToolReason;

interface OpenJobTurn {
  readonly job: BackgroundJob;
  readonly stepNumber: number;
  readonly eventId: string;
  readonly behavior: BehaviorConfig;
  readonly system: string;
  readonly messages: readonly ModelMessage[];
  readonly tools: AgentTools;
  readonly trust: TurnTrust;
  readonly closeStep: Effect.Effect<unknown>;
  readonly onJobEnded: () => void;
}

const jobTurnTraceOf = Effect.fnUntraced(function* jobTurnTraceOf(
  turn: OpenJobTurn,
  run: JobTurnRun
) {
  const redactor = yield* Redactor;
  const outcome = modelOutcomeOf(run);
  return {
    ...modelTraceOf({
      request: {
        kind: "copy",
        system: redactor.redact(turn.system),
        messages: turn.messages.map((message) =>
          redactor.redactMessage(tracedMessageOf(message))
        ),
      },
      outcome,
      tools: turn.tools,
      modelLatencyMillis: run.latencyMillis,
      redactor,
      trustLevelChange: Option.getOrUndefined(turn.trust.change()),
    }),
    eventId: turn.eventId,
    task: "job_turn",
    jobId: turn.job.jobId,
    stepNumber: turn.stepNumber,
    result: outcome._tag === "Replied" ? "model_replied" : "model_failed",
  } satisfies JobTurnTrace;
});

const committedEnd = Effect.fnUntraced(function* committedEnd(
  turn: OpenJobTurn,
  ending: JobTurnEnding
) {
  const jobs = yield* BackgroundJobs;
  const { jobId } = turn.job;
  if (ending._tag === "Failed") {
    return { _tag: "Failed", reason: ending.reason } satisfies JobTurnEnd;
  }
  const committed =
    ending._tag === "Continue"
      ? yield* jobs.recordContinued(jobId, turn.stepNumber, ending.notepad)
      : yield* jobs.recordFinished(jobId, turn.stepNumber, {
          kind: "result",
          text: ending.result,
        });
  if (committed && ending._tag === "Finish") {
    turn.onJobEnded();
  }
  if (committed) {
    return {
      _tag: ending._tag === "Continue" ? "Continued" : "Finished",
    } satisfies JobTurnEnd;
  }
  const isRunning = yield* jobs.isRunning(jobId);
  return { _tag: isRunning ? "Continued" : "Ended" } satisfies JobTurnEnd;
});

const finishJobTurn = Effect.fnUntraced(function* finishJobTurn(
  turn: OpenJobTurn,
  run: JobTurnRun
) {
  yield* turn.closeStep;
  const traces = yield* TurnTraces;
  yield* traces.record(yield* jobTurnTraceOf(turn, run));
  const ending: JobTurnEnding =
    run._tag === "Replied"
      ? endingOfReply(run.reply, turn.behavior)
      : { _tag: "Failed", reason: failedRunReason(run) };
  const end = yield* committedEnd(turn, ending);
  yield* (yield* TurnProgress).forgetSettled([turn.eventId]);
  return end;
});

const jobTrustOf = (trust: TurnTrust): JobTrust => ({
  trustLevel: trust.current(),
  sourceConnections: trust.sourceConnections(),
  gotUntrustedFileText: trust.gotUntrustedFileText(),
});

interface JobTurnStart {
  readonly jobId: string;
  readonly stepNumber: number;
  readonly behavior: BehaviorConfig;
  readonly onJobEnded: () => void;
}

export const openJobTurn = Effect.fnUntraced(function* openJobTurn({
  jobId,
  stepNumber,
  behavior,
  onJobEnded,
}: JobTurnStart) {
  const jobs = yield* BackgroundJobs;
  const found = yield* jobs.byId(jobId);
  if (Option.isNone(found) || found.value.status !== "running") {
    return { _tag: "Ended" } satisfies JobTurnOpening;
  }
  const job = found.value;
  if (job.stepsDone >= stepNumber) {
    return { _tag: "Continued" } satisfies JobTurnOpening;
  }
  const reached = yield* reachedCostLimit(behavior);
  if (reached !== undefined) {
    return {
      _tag: "CostLimitReached",
      resetsAt: reached.resetsAt,
    } satisfies JobTurnOpening;
  }
  const eventId = jobTurnEventIdOf(jobId, stepNumber);
  const messages = yield* jobTurnMessages(behavior, job, stepNumber);
  const tools = jobTurnToolsOf(
    {
      notes: yield* Notes,
      undos: yield* ChangeUndos,
      progress: yield* TurnProgress,
      redactor: yield* Redactor,
      preferences: yield* OwnerPreferences,
      behavior,
    },
    eventId
  );
  const trust = turnTrustGiven(
    {
      trustLevel: job.trust.trustLevel,
      historyTrustLevel: job.trust.trustLevel,
      requestSourceConnections: job.trust.sourceConnections,
      inputs: messages,
      turnContext: "",
      gotUntrustedFileText: job.trust.gotUntrustedFileText,
    },
    []
  );
  const keepTrust = Effect.suspend(() =>
    jobs.raiseTrust(jobId, jobTrustOf(trust))
  ).pipe(Effect.orDie);
  const host = jobTurnHost({
    host: inProcessToolHost({
      tools,
      turnGate: { trust, approvalMode: "AskOwner" },
    }),
    keepTrust,
    isRunning: jobs.isRunning(jobId).pipe(Effect.orDie),
  });
  yield* keepTrust;
  const ledger = yield* UsageLedger;
  const context = yield* Effect.context<
    BackgroundJobs | Redactor | TurnProgress | TurnTraces
  >();
  const turn: OpenJobTurn = {
    job,
    stepNumber,
    eventId,
    behavior,
    system: jobTurnSystemText,
    messages,
    tools,
    trust,
    closeStep: host.endStep,
    onJobEnded,
  };
  const session: JobTurnSession = {
    recordUsage: (modelId, usage) =>
      ledger
        .record({ task: "background_job", eventId }, modelId, usage)
        .pipe(Effect.orDie),
    finish: (run) =>
      finishJobTurn(turn, run).pipe(
        Effect.orDie,
        Effect.provideContext(context)
      ),
  };
  return {
    _tag: "Run",
    request: {
      system: jobTurnSystemText,
      messages,
      stepLimit: behavior.jobTurnMaxToolSteps,
      timeLimitMillis: behavior.jobTurnTimeLimitMillis,
    },
    toolHost: yield* toolHostTargetOf(host),
    turn: new JobTurnTarget(session, Effect.runPromiseWith(context)),
  } satisfies JobTurnOpening;
});
