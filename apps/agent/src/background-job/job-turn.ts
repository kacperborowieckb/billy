import { Clock, Effect, Option } from "effect";

import { backgroundJobRunOrigin } from "../approval/approval-origin.ts";
import { urlsInText } from "../approval/found-urls.ts";
import { grantReviewOf } from "../approval/grant-review.ts";
import type { Outbox } from "../approval/outbox.ts";
import { PendingApprovals } from "../approval/pending-approvals.ts";
import type { DraftApproval } from "../approval/pending-approvals.ts";
import type { ProposalActionRuns } from "../approval/proposal-action-runs.ts";
import { turnStartGiven, turnTrustGiven } from "../approval/turn-trust.ts";
import { unaskedChangesOf } from "../approval/unasked-changes.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { BillyPages } from "../billy-page/billy-pages.ts";
import type { Channels } from "../channels/channels.ts";
import type { ContactDetails } from "../contact-details/contact-details.ts";
import { holdsFormCard } from "../form-send/form-cards.ts";
import { formLinesOf } from "../form-send/form-lines.ts";
import { isFormErrandOfOwner } from "../goal-work/form-errand.ts";
import { goalFinishOf, goalTurnOf } from "../goal-work/goal-turn.ts";
import type { GoalTurn } from "../goal-work/goal-turn.ts";
import { partBriefFactsOf } from "../job-part/part-brief-facts.ts";
import { partsForStep } from "../job-part/part-context.ts";
import type { McpConnections } from "../mcp/mcp-connections.ts";
import { inProcessToolHost } from "../model-gateway/in-process-tool-host.ts";
import { alwaysAskReview } from "../model-gateway/tool-approval.ts";
import { toolHostTargetOf } from "../model-gateway/tool-host-rpc.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import { runHoldOf } from "../own-work/held-run.ts";
import type { RunHold } from "../own-work/held-run.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { agentToolServices } from "../personal-agent/agent-tool-services.ts";
import { ownerAskingOf } from "../personal-agent/approval-step.ts";
import type { Inbox } from "../personal-agent/inbox.ts";
import type { OwnerChannelConversation } from "../personal-agent/owner-channel-conversation.ts";
import { reachedCostLimit } from "../personal-agent/owner-cost-limit-gate.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import { responseMessagesOf } from "../personal-agent/turn-record.ts";
import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { factsOfRunningJob } from "../run-tools/facts-of-run.ts";
import { toolsOfRun } from "../run-tools/tools-of-run.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type { TurnTraces } from "../tracing/turn-trace.ts";
import { webSearchOffRulesFor } from "../web-search/web-search-off-rule.ts";
import { WorkLog } from "../work-log/work-log.ts";
import { leavesOutPartsOfReads } from "./approved-reads.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import type { BackgroundJob } from "./background-jobs.ts";
import { stopsWithoutSubject } from "./end-due-waits.ts";
import { waitsForBudget } from "./job-budget-wait.ts";
import { approvedReadsIn, callsOfJob } from "./job-call-outcomes.ts";
import { onceForEachCall } from "./job-card-asking.ts";
import { isForgotten } from "./job-forgotten.ts";
import { jobMoneyCheckOf, pausedAtJobLimit } from "./job-limits.ts";
import { waitsAfterStep } from "./job-owner-wait.ts";
import { keepJobTurnReceipt } from "./job-receipt.ts";
import { wordsAndFormsOf } from "./job-steering.ts";
import { jobTurnTrustSourceOf } from "./job-trust.ts";
import { committedEnd } from "./job-turn-commit.ts";
import {
  ownerWordsOfJob,
  jobTurnMessages,
  jobTurnSystemTextOf,
  textThatAsksForEnding,
} from "./job-turn-context.ts";
import { endingOfReply } from "./job-turn-ending.ts";
import type { JobTurnEnding } from "./job-turn-ending.ts";
import { jobTurnEventIdOf } from "./job-turn-event-id.ts";
import { jobTurnHost } from "./job-turn-host.ts";
import { failedRunReason, modelOutcomeOf } from "./job-turn-outcome.ts";
import { jobTurnServices } from "./job-turn-services.ts";
import { JobTurnTarget } from "./job-turn-target.ts";
import type {
  JobTurnEnd,
  JobTurnOpening,
  JobTurnRun,
  JobTurnSession,
  JobTurnStart,
} from "./job-turn-target.ts";
import { recordJobTurnTrace } from "./job-turn-trace.ts";
import type { TracedJobTurn } from "./job-turn-trace.ts";
import { workLogOfJobTurn } from "./job-turn-work-log.ts";
import { waitLinesOf } from "./job-wait-context.ts";
import { waitThatEndedBefore } from "./job-wait.ts";
import { keepingJobTrust } from "./keep-job-trust.ts";
import { pageResearchOfJob } from "./page-research-of-job.ts";

interface OpenJobTurn extends TracedJobTurn {
  readonly job: BackgroundJob;
  readonly behavior: BehaviorConfig;
  readonly closeStep: Effect.Effect<unknown>;
  readonly drafts: readonly DraftApproval[];
  readonly services: OwnerMessageToolServices;
  readonly goal: GoalTurn | undefined;
  readonly urlsOfJob: readonly string[];
  readonly wordsRead: readonly string[];
  readonly onMessageWaits: () => void;
  readonly hold: RunHold;
}

const isRunAgain = ({ _tag }: JobTurnEnd) =>
  _tag === "Failed" || _tag === "OwnWorkPaused";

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
  yield* recordJobTurnTrace(turn, run);
  const messages = [
    ...turn.earlierSteps,
    ...responseMessagesOf(modelOutcomeOf(run)),
  ];
  const ending: JobTurnEnding =
    run._tag === "Replied"
      ? endingOfReply(run.reply, turn)
      : { _tag: "Failed", reason: failedRunReason(run) };
  const sendWaits = yield* keepJobTurnReceipt({
    jobId: turn.job.jobId,
    eventId: turn.eventId,
    tools: turn.tools,
    steps: messages,
    trustLevel: turn.trust.current(),
  });
  if (sendWaits) {
    turn.onMessageWaits();
  }
  const end =
    ending._tag === "Failed" && (yield* turn.hold.isHeld)
      ? ({ _tag: "OwnWorkPaused" } satisfies JobTurnEnd)
      : yield* committedEnd({ ...turn, messages }, ending);
  if (!isRunAgain(end)) {
    yield* (yield* TurnProgress).forgetSettled([turn.eventId]);
  }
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
    return {
      _tag: (yield* waitsAfterStep(jobId, stepNumber))
        ? "WaitsForOwner"
        : "Continued",
    } satisfies JobTurnOpening;
  }
  const endedWait = waitThatEndedBefore(job.wait, stepNumber);
  if (
    (endedWait !== undefined || job.origin === "goal_plan") &&
    (yield* stopsWithoutSubject(job))
  ) {
    return { _tag: "Ended" } satisfies JobTurnOpening;
  }
  const reached = yield* reachedCostLimit(behavior);
  if (reached !== undefined) {
    return {
      _tag: "CostLimitReached",
      resetsAt: reached.resetsAt,
    } satisfies JobTurnOpening;
  }
  if (yield* waitsForBudget(job, behavior)) {
    onMessageWaits();
    return { _tag: "JobWaits" } satisfies JobTurnOpening;
  }
  if (yield* pausedAtJobLimit(job, behavior, onMessageWaits)) {
    return { _tag: "JobLimitReached" } satisfies JobTurnOpening;
  }
  const { words, forms } = yield* wordsAndFormsOf(jobs, jobId);
  const isFormErrand = isFormErrandOfOwner(forms, words.texts);
  const calls = yield* callsOfJob(jobId, stepNumber - 1);
  const approvedReads = approvedReadsIn(calls);
  const facts = factsOfRunningJob(job, {
    isFormErrand,
    leavesOutResults: leavesOutPartsOfReads(approvedReads, behavior),
  });
  const hold = yield* runHoldOf(facts.startedBy);
  const eventId = jobTurnEventIdOf(jobId, stepNumber);
  const deadlineAtMillis =
    (yield* Clock.currentTimeMillis) + behavior.jobTurnTimeLimitMillis;
  yield* (yield* PendingApprovals).dropDrafts(eventId);
  const workLog = yield* WorkLog;
  const parts = yield* partsForStep(job, stepNumber);
  const logOfTurn = yield* workLogOfJobTurn(
    { ...job, trust: parts.trust },
    behavior
  );
  const steeredJob = { ...job, steering: words.texts };
  const agentServices = { ...(yield* agentToolServices), behavior };
  const goal = yield* goalTurnOf(agentServices, job, { isFormErrand });
  const { ownerContext, jobContext } = yield* jobTurnMessages(behavior, {
    job: steeredJob,
    stepNumber,
    calls,
    workLog: logOfTurn.section,
    partLines: [...parts.lines, ...parts.pictureLines],
    formLines: formLinesOf(forms),
    wordsInLastForm: words.inLastForm,
    goalLines: goal?.lines ?? [],
    waitLines:
      endedWait === undefined ? [] : yield* waitLinesOf(endedWait, behavior),
  });
  const messages = [ownerContext, jobContext];
  const trustSource = jobTurnTrustSourceOf(logOfTurn.trust, {
    ownerContext,
    jobContext,
    approvedReads,
  });
  const earlierSteps = yield* (yield* TurnProgress).completedFor(eventId);
  const trust = turnTrustGiven(trustSource, earlierSteps);
  const ledger = yield* UsageLedger;
  const isJobRunning = jobs.isRunning(jobId).pipe(Effect.orDie);
  const services = {
    ...agentServices,
    ...(goal === undefined
      ? {}
      : { privateQueryRefusalOf: goal.privateQueryRefusalOf }),
  };
  const urlsOfJob = [
    ...job.foundUrls,
    ...parts.links,
    ...urlsInText(ownerWordsOfJob(steeredJob)),
  ];
  const drafts: DraftApproval[] = [];
  const tools = toolsOfRun({
    facts,
    eventId,
    services,
    burst: Option.none(),
    answeredBurst: Option.none(),
    jobId,
    jobStep: {
      jobId,
      stepNumber,
      briefFacts: partBriefFactsOf(services, {
        job: steeredJob,
        eventId,
        trust,
      }),
    },
    workLogRun: logOfTurn.run,
    goalFinish:
      goal === undefined ? undefined : goalFinishOf(goal, { trust, urlsOfJob }),
    pageResearch: pageResearchOfJob(
      { jobs, workLog },
      {
        job: steeredJob,
        steeringEventIds: words.eventIds,
        eventId,
        trust,
        urlsOfJob,
        logEntryIds: logOfTurn.entryIds,
      }
    ),
    jobWork: {
      services: yield* jobTurnServices,
      scope: {
        jobId,
        eventId,
        deadlineAtMillis,
        trustLevel: () => trust.current(),
        ownerWords: ownerWordsOfJob(steeredJob),
        newestWords: words.newest,
        approvedReads,
        isJobRunning,
        isJobMoneySpent: yield* jobMoneyCheckOf(jobId, behavior),
        onMessageWaits,
        hasFormCard: () => holdsFormCard(drafts),
      },
    },
  });
  const keepTrust = yield* keepingJobTrust({
    jobId,
    eventId,
    trust,
    logEntryIds: logOfTurn.entryIds,
  });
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
    | BillyPages
    | Channels
    | ContactDetails
    | Inbox
    | McpConnections
    | Outbox
    | OwnerChannelConversation
    | OwnerPreferences
    | PendingApprovals
    | ProposalActionRuns
    | Redactor
    | TurnProgress
    | TurnTraces
  >();
  const system = [
    jobTurnSystemTextOf(facts),
    ...webSearchOffRulesFor(tools),
  ].join("\n");
  const turn: OpenJobTurn = {
    job,
    parent: {
      eventId: job.startEventId,
      ...(job.subjectId === null ? {} : { subjectId: job.subjectId }),
    },
    stepNumber,
    eventId,
    behavior,
    system,
    messages,
    earlierSteps,
    tools,
    trust,
    start: turnStartGiven(trustSource),
    closeStep: host.endStep,
    drafts,
    services: agentServices,
    goal,
    urlsOfJob,
    wordsRead: words.eventIds,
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
      system,
      messages: [...messages, ...earlierSteps],
      stepLimit: behavior.jobTurnMaxToolSteps,
      deadlineAtMillis,
      textThatAsksForEnding,
    },
    toolHost: yield* toolHostTargetOf(host),
    turn: new JobTurnTarget(session, Effect.runPromiseWith(context)),
  } satisfies JobTurnOpening;
});
