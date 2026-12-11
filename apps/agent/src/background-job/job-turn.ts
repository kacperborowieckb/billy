import type { ModelMessage } from "ai";
import { RpcTarget } from "cloudflare:workers";
import { Clock, Effect, Option } from "effect";

import { backgroundJobRunOrigin } from "../approval/approval-origin.ts";
import { grantReviewOf } from "../approval/grant-review.ts";
import type { Outbox } from "../approval/outbox.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import type { ProposalActionRuns } from "../approval/proposal-action-runs.ts";
import { turnTrustGiven } from "../approval/turn-trust.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import { unaskedChangesOf } from "../approval/unasked-changes.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { FileExtractor } from "../file/file-extractor.ts";
import type { McpConnections } from "../mcp/mcp-connections.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import type { RunHostEffect } from "../model-gateway/ai-sdk-calls.ts";
import { inProcessToolHost } from "../model-gateway/in-process-tool-host.ts";
import type { ModelErrorKind } from "../model-gateway/model-error-kind.ts";
import type { ModelReply } from "../model-gateway/model-gateway.ts";
import type { ReasoningEffort } from "../model-gateway/model-provider.ts";
import type { ModelStep } from "../model-gateway/model-step.ts";
import { ModelUnavailable } from "../model-gateway/model-unavailable.ts";
import { StepLimitReached } from "../model-gateway/step-limit-reached.ts";
import { alwaysAskReview } from "../model-gateway/tool-approval.ts";
import { toolDefinitionsOf } from "../model-gateway/tool-definitions.ts";
import { toolHostTargetOf } from "../model-gateway/tool-host-rpc.ts";
import type { ToolHostTarget } from "../model-gateway/tool-host-rpc.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import type { Usage } from "../model-gateway/usage-ledger.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { agentToolServices } from "../personal-agent/agent-tool-services.ts";
import { ownerAskingOf } from "../personal-agent/approval-step.ts";
import { reachedCostLimit } from "../personal-agent/owner-cost-limit-gate.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import {
  modelTraceOf,
  responseMessagesOf,
} from "../personal-agent/turn-record.ts";
import type { ModelOutcome } from "../personal-agent/turn-record.ts";
import { offeredToolsOfDefinitions } from "../tracing/offered-tools.ts";
import { tracedMessageOf } from "../tracing/outside-read-traces.ts";
import { Redactor } from "../tracing/redactor.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import type { JobTurnTrace } from "../tracing/turn-trace.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { BackgroundJob } from "./background-jobs.ts";
import { callsOfJobStep, waitsForOwner } from "./job-call-outcomes.ts";
import { onceForEachCall } from "./job-card-asking.ts";
import { pausedAtJobLimit } from "./job-limits.ts";
import { queueJobTurnReceipt } from "./job-receipt.ts";
import type { JobTrust } from "./job-trust.ts";
import {
  committedEnd,
  endingOfReply,
  noEndingToolReason,
} from "./job-turn-commit.ts";
import type { JobTurnEnding } from "./job-turn-commit.ts";
import { jobTurnMessages, jobTurnSystemText } from "./job-turn-context.ts";
import { jobTurnEventIdOf } from "./job-turn-event-id.ts";
import { jobTurnHost } from "./job-turn-host.ts";
import { jobTurnToolsOf } from "./job-turn-tools.ts";

export interface JobTurnRequest {
  readonly system: string;
  readonly messages: readonly ModelMessage[];
  readonly stepLimit: number;
  readonly deadlineAtMillis: number;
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
  | { readonly _tag: "WaitsForOwner" }
  | { readonly _tag: "Ended" }
  | { readonly _tag: "CostLimitReached"; readonly resetsAt: string }
  | { readonly _tag: "JobLimitReached" };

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
  readonly drafts: readonly DraftApproval[];
  readonly onMessageWaits: () => void;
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
    offeredTools: offeredToolsOfDefinitions(
      yield* toolDefinitionsOf(turn.tools)
    ),
    result: outcome._tag === "Replied" ? "model_replied" : "model_failed",
  } satisfies JobTurnTrace;
});

const finishJobTurn = Effect.fnUntraced(function* finishJobTurn(
  turn: OpenJobTurn,
  run: JobTurnRun
) {
  yield* turn.closeStep;
  yield* (yield* BackgroundJobs).addWorkTime(turn.job.jobId, run.latencyMillis);
  const traces = yield* TurnTraces;
  yield* traces.record(yield* jobTurnTraceOf(turn, run));
  const ending: JobTurnEnding =
    run._tag === "Replied"
      ? endingOfReply(run.reply, turn.behavior)
      : { _tag: "Failed", reason: failedRunReason(run) };
  const receiptWaits = yield* queueJobTurnReceipt({
    jobId: turn.job.jobId,
    eventId: turn.eventId,
    tools: turn.tools,
    steps: responseMessagesOf(modelOutcomeOf(run)),
    trustLevel: turn.trust.current(),
    behavior: turn.behavior,
  });
  if (receiptWaits) {
    turn.onMessageWaits();
  }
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
  readonly onMessageWaits: () => void;
}

export const openJobTurn = Effect.fnUntraced(function* openJobTurn({
  jobId,
  stepNumber,
  behavior,
  onMessageWaits,
}: JobTurnStart) {
  const jobs = yield* BackgroundJobs;
  const found = yield* jobs.byId(jobId);
  if (Option.isNone(found) || found.value.status !== "running") {
    return { _tag: "Ended" } satisfies JobTurnOpening;
  }
  const job = found.value;
  if (job.stepsDone >= stepNumber) {
    const waits = waitsForOwner(yield* callsOfJobStep(jobId, stepNumber));
    return {
      _tag: waits ? "WaitsForOwner" : "Continued",
    } satisfies JobTurnOpening;
  }
  const reached = yield* reachedCostLimit(behavior);
  if (reached !== undefined) {
    return {
      _tag: "CostLimitReached",
      resetsAt: reached.resetsAt,
    } satisfies JobTurnOpening;
  }
  if (yield* pausedAtJobLimit(job, behavior, onMessageWaits)) {
    return { _tag: "JobLimitReached" } satisfies JobTurnOpening;
  }
  const eventId = jobTurnEventIdOf(jobId, stepNumber);
  const deadlineAtMillis =
    (yield* Clock.currentTimeMillis) + behavior.jobTurnTimeLimitMillis;
  yield* (yield* PendingApprovals).dropDrafts(eventId);
  const messages = yield* jobTurnMessages(
    behavior,
    { ...job, steering: yield* jobs.steering.ofJob(jobId) },
    stepNumber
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
  const ledger = yield* UsageLedger;
  const tools = jobTurnToolsOf(
    {
      ...(yield* agentToolServices),
      behavior,
      extractor: yield* FileExtractor,
      recordExtractUsage: (extractEventId, modelId, usage) =>
        ledger
          .record(
            { task: "file_extract", eventId: extractEventId },
            modelId,
            usage
          )
          .pipe(Effect.orDie),
    },
    { jobId, eventId, trustLevel: () => trust.current() }
  );
  const keepTrust = Effect.suspend(() =>
    jobs.raiseTrust(jobId, jobTrustOf(trust))
  ).pipe(Effect.orDie);
  const drafts: DraftApproval[] = [];
  const draftingContext =
    yield* Effect.context<
      Effect.Services<ReturnType<ReturnType<typeof ownerAskingOf>>>
    >();
  const askingOwner = ownerAskingOf({
    asking: {
      _tag: "AskOwner",
      expiryMillis: behavior.jobCardExpiryMillis,
      maxProposals: behavior.maxProposalsPerRun,
      origin: backgroundJobRunOrigin(jobId, stepNumber),
    },
    turnEventId: eventId,
    trust,
    tools,
    drafts,
  });
  const host = jobTurnHost({
    host: inProcessToolHost({
      tools,
      turnGate: {
        trust,
        approvalMode: "AskOwner",
        runWithoutOwnerWords: true,
        eachLastingChangeWaitsForTap: true,
        callReview: {
          ...alwaysAskReview,
          ...(yield* unaskedChangesOf(jobId, behavior)).review,
          ...(yield* grantReviewOf(eventId)),
        },
        askOwner: onceForEachCall((call) =>
          askingOwner(call).pipe(Effect.provide(draftingContext), Effect.orDie)
        ),
      },
      deadlineAtMillis,
    }),
    keepTrust,
    isRunning: jobs.isRunning(jobId).pipe(Effect.orDie),
  });
  yield* keepTrust;
  const context = yield* Effect.context<
    | AgentStorage
    | BackgroundJobs
    | McpConnections
    | Outbox
    | PendingApprovals
    | ProposalActionRuns
    | Redactor
    | TurnProgress
    | TurnTraces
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
    drafts,
    onMessageWaits,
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
      deadlineAtMillis,
    },
    toolHost: yield* toolHostTargetOf(host),
    turn: new JobTurnTarget(session, Effect.runPromiseWith(context)),
  } satisfies JobTurnOpening;
});
