import type { ModelMessage } from "ai";
import { Clock, Effect, Option } from "effect";

import { backgroundJobRunOrigin } from "../approval/approval-origin.ts";
import { grantReviewOf } from "../approval/grant-review.ts";
import type { Outbox } from "../approval/outbox.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import type { ProposalActionRuns } from "../approval/proposal-action-runs.ts";
import type { StartTrust } from "../approval/start-trust.ts";
import { turnStartGiven, turnTrustGiven } from "../approval/turn-trust.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import { unaskedChangesOf } from "../approval/unasked-changes.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { BrowserTaskQueue } from "../browser-task/browser-task-queue.ts";
import { BrowserEngine } from "../browser/browser-engine.ts";
import { FileExtractor } from "../file/file-extractor.ts";
import type { McpConnections } from "../mcp/mcp-connections.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { inProcessToolHost } from "../model-gateway/in-process-tool-host.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import { ModelUnavailable } from "../model-gateway/model-unavailable.ts";
import { StepLimitReached } from "../model-gateway/step-limit-reached.ts";
import { alwaysAskReview } from "../model-gateway/tool-approval.ts";
import { toolDefinitionsOf } from "../model-gateway/tool-definitions.ts";
import { toolHostTargetOf } from "../model-gateway/tool-host-rpc.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import { runHoldOf } from "../own-work/held-run.ts";
import type { RunHold } from "../own-work/held-run.ts";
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
import { factsOfJob } from "../run-tools/facts-of-run.ts";
import { toolsOfRun } from "../run-tools/tools-of-run.ts";
import { offeredToolsOfDefinitions } from "../tracing/offered-tools.ts";
import { tracedMessageOf } from "../tracing/outside-read-traces.ts";
import { Redactor } from "../tracing/redactor.ts";
import { TurnTraces } from "../tracing/turn-trace.ts";
import type { JobTurnTrace } from "../tracing/turn-trace.ts";
import { mergedRecordIds } from "../work-log/records-read.ts";
import { WorkLog } from "../work-log/work-log.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { BackgroundJob } from "./background-jobs.ts";
import { callsOfJobStep, waitsForOwner } from "./job-call-outcomes.ts";
import { onceForEachCall } from "./job-card-asking.ts";
import { pausedAtJobLimit } from "./job-limits.ts";
import { queueJobTurnReceipt } from "./job-receipt.ts";
import { jobTrustOf, jobTurnTrustSourceOf } from "./job-trust.ts";
import {
  committedEnd,
  endingOfReply,
  noEndingToolReason,
} from "./job-turn-commit.ts";
import type { JobTurnEnding } from "./job-turn-commit.ts";
import {
  ownerWordsOfJob,
  jobTurnMessages,
  jobTurnSystemText,
  textThatAsksForEnding,
} from "./job-turn-context.ts";
import { jobTurnEventIdOf } from "./job-turn-event-id.ts";
import { jobTurnHost } from "./job-turn-host.ts";
import { JobTurnTarget } from "./job-turn-target.ts";
import type {
  JobTurnEnd,
  JobTurnOpening,
  JobTurnRun,
  JobTurnSession,
  JobTurnStart,
} from "./job-turn-target.ts";
import { workLogOfJobTurn } from "./job-turn-work-log.ts";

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
  readonly start: StartTrust;
  readonly closeStep: Effect.Effect<unknown>;
  readonly drafts: readonly DraftApproval[];
  readonly onMessageWaits: () => void;
  readonly hold: RunHold;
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
      startReason: Option.getOrUndefined(turn.start.startReason),
      trustLevelChange: Option.getOrUndefined(turn.trust.change()),
    }),
    eventId: turn.eventId,
    task: "job_turn",
    jobId: turn.job.jobId,
    jobStart: turn.job.origin,
    parent: {
      eventId: turn.job.startEventId,
      ...(turn.job.subjectId === null ? {} : { subjectId: turn.job.subjectId }),
    },
    stepNumber: turn.stepNumber,
    offeredTools: offeredToolsOfDefinitions(
      yield* toolDefinitionsOf(turn.tools)
    ),
    result: outcome._tag === "Replied" ? "model_replied" : "model_failed",
  } satisfies JobTurnTrace;
});

const isForgotten = (jobId: string) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.byId(jobId)),
    Effect.map(
      Option.match({
        onNone: () => true,
        onSome: ({ status }) => status === "forgotten",
      })
    )
  );

const finishJobTurn = Effect.fnUntraced(function* finishJobTurn(
  turn: OpenJobTurn,
  run: JobTurnRun
) {
  yield* turn.closeStep;
  if (yield* isForgotten(turn.job.jobId)) {
    yield* (yield* TurnProgress).forgetSettled([turn.eventId]);
    return { _tag: "Ended" } satisfies JobTurnEnd;
  }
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
  const end =
    ending._tag === "Failed" && (yield* turn.hold.isHeld)
      ? ({ _tag: "OwnWorkPaused" } satisfies JobTurnEnd)
      : yield* committedEnd(turn, ending);
  yield* (yield* TurnProgress).forgetSettled([turn.eventId]);
  return end;
});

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
  const facts = factsOfJob[job.origin];
  const hold = yield* runHoldOf(facts.startedBy);
  const eventId = jobTurnEventIdOf(jobId, stepNumber);
  const deadlineAtMillis =
    (yield* Clock.currentTimeMillis) + behavior.jobTurnTimeLimitMillis;
  yield* (yield* PendingApprovals).dropDrafts(eventId);
  const workLog = yield* WorkLog;
  const logOfTurn = yield* workLogOfJobTurn(job, behavior);
  const steeredJob = {
    ...job,
    steering: yield* jobs.steering.ofJob(jobId),
  };
  const { ownerContext, jobContext } = yield* jobTurnMessages(behavior, {
    job: steeredJob,
    stepNumber,
    workLog: logOfTurn.section,
  });
  const messages = [ownerContext, jobContext];
  const trustSource = jobTurnTrustSourceOf(logOfTurn.trust, {
    ownerContext,
    jobContext,
  });
  const trust = turnTrustGiven(trustSource, []);
  const ledger = yield* UsageLedger;
  const isJobRunning = jobs.isRunning(jobId).pipe(Effect.orDie);
  const tools = toolsOfRun({
    facts,
    eventId,
    services: { ...(yield* agentToolServices), behavior },
    burst: Option.none(),
    answeredBurst: Option.none(),
    jobId,
    workLogRun: logOfTurn.run,
    jobWork: {
      services: {
        extractor: yield* FileExtractor,
        modelGateway: yield* ModelGateway,
        browserEngine: yield* BrowserEngine,
        browserTaskQueue: yield* BrowserTaskQueue,
        recordExtractUsage: (extractEventId, modelId, usage) =>
          ledger
            .record(
              { task: "file_extract", eventId: extractEventId },
              modelId,
              usage
            )
            .pipe(Effect.orDie),
      },
      scope: {
        jobId,
        eventId,
        deadlineAtMillis,
        trustLevel: () => trust.current(),
        ownerWords: ownerWordsOfJob(steeredJob),
        isJobRunning,
      },
    },
  });
  const keepTrust = workLog.recordIdsReadIn(eventId).pipe(
    Effect.flatMap((recordIds) =>
      jobs.raiseTrust(
        jobId,
        jobTrustOf(trust),
        mergedRecordIds(logOfTurn.entryIds, recordIds)
      )
    ),
    Effect.orDie
  );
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
    host: hold.guarded(
      inProcessToolHost({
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
            askingOwner(call).pipe(
              Effect.provide(draftingContext),
              Effect.orDie
            )
          ),
        },
        deadlineAtMillis,
      })
    ),
    keepTrust,
    isRunning: isJobRunning,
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
    start: turnStartGiven(trustSource),
    closeStep: host.endStep,
    drafts,
    onMessageWaits,
    hold,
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
      task: "background_job",
      system: jobTurnSystemText,
      messages,
      stepLimit: behavior.jobTurnMaxToolSteps,
      deadlineAtMillis,
      textThatAsksForEnding,
    },
    toolHost: yield* toolHostTargetOf(host),
    turn: new JobTurnTarget(session, Effect.runPromiseWith(context)),
  } satisfies JobTurnOpening;
});
