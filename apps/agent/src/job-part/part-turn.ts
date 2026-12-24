import type { ModelMessage } from "ai";
import { Clock, Effect, Option, Schema } from "effect";

import { turnStartGiven, turnTrustGiven } from "../approval/turn-trust.ts";
import type { TurnTrustSource } from "../approval/turn-trust.ts";
import { BackgroundJobs } from "../background-job/background-jobs.ts";
import type { BackgroundJob } from "../background-job/background-jobs.ts";
import { budgetResetAtStepOf } from "../background-job/job-budget-wait.ts";
import { pausedAtJobLimit } from "../background-job/job-limits.ts";
import { isJobHeld } from "../background-job/job-own-work-wait.ts";
import { jobTurnEventIdOf } from "../background-job/job-turn-event-id.ts";
import { jobTurnHost } from "../background-job/job-turn-host.ts";
import { failedRunReason } from "../background-job/job-turn-outcome.ts";
import { jobTurnServices } from "../background-job/job-turn-services.ts";
import { JobTurnTarget } from "../background-job/job-turn-target.ts";
import type {
  JobTurnEnd,
  JobTurnOpening,
  JobTurnRun,
  JobTurnStart,
} from "../background-job/job-turn-target.ts";
import { recordJobTurnTrace } from "../background-job/job-turn-trace.ts";
import type { TracedJobTurn } from "../background-job/job-turn-trace.ts";
import { isForgotten } from "../background-job/job-turn.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Files } from "../file/files.ts";
import { inProcessToolHost } from "../model-gateway/in-process-tool-host.ts";
import { toolHostTargetOf } from "../model-gateway/tool-host-rpc.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import { runHoldOf } from "../own-work/held-run.ts";
import type { RunHold } from "../own-work/held-run.ts";
import { agentToolServices } from "../personal-agent/agent-tool-services.ts";
import { reachedCostLimit } from "../personal-agent/owner-cost-limit-gate.ts";
import { TurnProgress } from "../personal-agent/turn-progress.ts";
import { factsOfPart } from "../run-tools/facts-of-run.ts";
import { toolsOfRun } from "../run-tools/tools-of-run.ts";
import { ownerCurrentTimeText } from "../time/owner-current-time.ts";
import type { Redactor } from "../tracing/redactor.ts";
import type { TurnTraces } from "../tracing/turn-trace.ts";
import { webSearchDestination } from "../web-search/web-search-names.ts";
import { FinishPartInputOf } from "./finish-part-tool.ts";
import type { JobPart } from "./job-parts.ts";
import {
  partInputText,
  partSystemText,
  textThatAsksForPartEnding,
} from "./part-context.ts";
import { partEventIdOf } from "./part-ids.ts";
import type { PartRun } from "./part-ids.ts";
import type { PartResult } from "./part-result.ts";
import { finishPartToolName } from "./part-values.ts";

interface OpenPartTurn extends TracedJobTurn {
  readonly partRun: PartRun;
  readonly behavior: BehaviorConfig;
  readonly closeStep: Effect.Effect<unknown>;
  readonly hold: RunHold;
}

const runningPartOf = Effect.fnUntraced(function* runningPartOf(
  partRun: PartRun
) {
  const jobs = yield* BackgroundJobs;
  const job = (yield* jobs.byId(partRun.jobId)).pipe(
    Option.filter(({ status }) => status === "running")
  );
  const part = yield* jobs.parts.runningPart(partRun);
  return Option.all({ job, part });
});

export const isPartRunning = (partRun: PartRun) =>
  runningPartOf(partRun).pipe(Effect.map(Option.isSome));

const wakeJobAfterPart = (jobId: string) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.wake(jobId)),
    Effect.catchTag("JobWorkflowFailed", ({ cause }) =>
      Effect.logWarning(
        "The job was not woken after a Part; it looks again within an hour",
        { jobId, cause }
      )
    )
  );

const picturesOfPart = (partRun: PartRun) =>
  Files.pipe(
    Effect.flatMap((files) => files.picturesOfJob(partRun.jobId)),
    Effect.map((pictures) =>
      pictures.filter(({ sourceEventId }) =>
        sourceEventId.startsWith(`${partEventIdOf(partRun)}:`)
      )
    )
  );

const resultOfRun = Effect.fnUntraced(function* resultOfRun(
  { behavior, partRun, trust }: OpenPartTurn,
  run: JobTurnRun
) {
  const ended =
    run._tag === "Replied"
      ? run.reply.endedWith.find(({ name }) => name === finishPartToolName)
      : undefined;
  const finished = Schema.decodeUnknownOption(
    Schema.fromJsonString(FinishPartInputOf(behavior.jobNotepadMaxCharacters))
  )(ended?.input);
  if (Option.isNone(finished)) {
    return;
  }
  const { result, links = [] } = finished.value;
  return {
    text: result,
    links: [...new Set(links)].filter(trust.isFoundUrl),
    sources: trust.sourceConnections(),
    screenshots: (yield* picturesOfPart(partRun)).map(({ name }) => name),
  } satisfies PartResult;
});

const committedPart = Effect.fnUntraced(function* committedPart(
  turn: OpenPartTurn,
  run: JobTurnRun
) {
  const { partRun, eventId, hold } = turn;
  const { parts } = yield* BackgroundJobs;
  const progress = yield* TurnProgress;
  if (!(yield* isPartRunning(partRun))) {
    yield* progress.forgetSettled([eventId]);
    return { _tag: "Ended" } satisfies JobTurnEnd;
  }
  const result = yield* resultOfRun(turn, run);
  if (result === undefined) {
    return (yield* hold.isHeld)
      ? ({ _tag: "OwnWorkPaused" } satisfies JobTurnEnd)
      : ({
          _tag: "Failed",
          reason: failedRunReason(run),
        } satisfies JobTurnEnd);
  }
  yield* parts.end(partRun, { status: "done", result });
  yield* progress.forgetSettled([eventId]);
  yield* wakeJobAfterPart(partRun.jobId);
  return { _tag: "Finished" } satisfies JobTurnEnd;
});

const finishPartTurn = Effect.fnUntraced(function* finishPartTurn(
  turn: OpenPartTurn,
  run: JobTurnRun
) {
  const { jobId } = turn.partRun;
  yield* turn.closeStep;
  if (yield* isForgotten(jobId)) {
    yield* (yield* TurnProgress).forgetSettled([turn.eventId]);
    return { _tag: "Ended" } satisfies JobTurnEnd;
  }
  yield* (yield* BackgroundJobs).addWorkTime(jobId, run.latencyMillis);
  yield* recordJobTurnTrace(turn, run);
  return yield* committedPart(turn, run);
});

const trustSourceOf = (brief: string, input: ModelMessage) =>
  ({
    trustLevel: "untrusted",
    historyTrustLevel: "untrusted",
    requestSourceConnections: [webSearchDestination],
    ownAccountsRead: [],
    inputs: [input],
    turnContext: "",
    ownerWords: brief,
    mayHoldPrivateText: false,
    knowsPrivateText: false,
  }) satisfies TurnTrustSource;

const runOfPart = Effect.fnUntraced(function* runOfPart(
  partRun: PartRun,
  { job, part }: { readonly job: BackgroundJob; readonly part: JobPart },
  behavior: BehaviorConfig
) {
  const { jobId } = partRun;
  const { brief } = part;
  const eventId = partEventIdOf(partRun);
  const facts = factsOfPart(job.origin);
  const hold = yield* runHoldOf(facts.startedBy);
  const deadlineAtMillis =
    (yield* Clock.currentTimeMillis) + behavior.jobTurnTimeLimitMillis;
  const input: ModelMessage = {
    role: "user",
    content: partInputText(brief, yield* ownerCurrentTimeText(behavior)),
  };
  const earlierSteps = yield* (yield* TurnProgress).completedFor(eventId);
  const trustSource = trustSourceOf(brief, input);
  const trust = turnTrustGiven(trustSource, earlierSteps);
  const context = yield* Effect.context<
    BackgroundJobs | Files | Redactor | TurnProgress | TurnTraces
  >();
  const isRunning = isPartRunning(partRun).pipe(
    Effect.orDie,
    Effect.provideContext(context)
  );
  const tools = toolsOfRun({
    facts,
    eventId,
    services: { ...(yield* agentToolServices), behavior },
    burst: Option.none(),
    answeredBurst: Option.none(),
    jobId,
    jobWork: {
      services: yield* jobTurnServices,
      scope: {
        jobId,
        eventId,
        deadlineAtMillis,
        trustLevel: () => trust.current(),
        ownerWords: brief,
        isJobRunning: isRunning,
      },
    },
  });
  const host = jobTurnHost({
    host: hold.guarded(
      inProcessToolHost({
        tools,
        turnGate: { trust, approvalMode: "Unavailable" },
        deadlineAtMillis,
      })
    ),
    keepTrust: Effect.void,
    isRunning,
  });
  const turn: OpenPartTurn = {
    partRun,
    job,
    parent: { eventId: jobTurnEventIdOf(jobId, part.startedInStep) },
    stepNumber: part.startedInStep,
    part: partRun.partNumber,
    eventId,
    behavior,
    system: partSystemText,
    messages: [input],
    earlierSteps,
    tools,
    trust,
    start: turnStartGiven(trustSource),
    closeStep: host.endStep,
    hold,
  };
  const ledger = yield* UsageLedger;
  return {
    _tag: "Run",
    request: {
      task: "background_job",
      system: partSystemText,
      messages: [input, ...earlierSteps],
      stepLimit: behavior.jobTurnMaxToolSteps,
      deadlineAtMillis,
      textThatAsksForEnding: textThatAsksForPartEnding,
    },
    toolHost: yield* toolHostTargetOf(host),
    turn: new JobTurnTarget(
      {
        recordUsage: (modelId, usage) =>
          ledger
            .record({ task: "background_job", eventId }, modelId, usage)
            .pipe(Effect.orDie),
        finish: (run) =>
          finishPartTurn(turn, run).pipe(
            Effect.orDie,
            Effect.provideContext(context)
          ),
      },
      Effect.runPromiseWith(context)
    ),
  } satisfies JobTurnOpening;
});

export const openPartTurn = Effect.fnUntraced(function* openPartTurn(
  partRun: PartRun,
  { behavior, onMessageWaits }: JobTurnStart
) {
  const running = yield* runningPartOf(partRun);
  if (Option.isNone(running)) {
    return { _tag: "Ended" } satisfies JobTurnOpening;
  }
  if (yield* isJobHeld(partRun.jobId)) {
    return { _tag: "OwnWorkPaused" } satisfies JobTurnOpening;
  }
  const reached = yield* reachedCostLimit(behavior);
  if (reached !== undefined) {
    return {
      _tag: "CostLimitReached",
      resetsAt: reached.resetsAt,
    } satisfies JobTurnOpening;
  }
  const budgetResetsAt = yield* budgetResetAtStepOf(
    running.value.job,
    behavior
  );
  if (budgetResetsAt !== undefined) {
    return {
      _tag: "CostLimitReached",
      resetsAt: budgetResetsAt,
    } satisfies JobTurnOpening;
  }
  if (yield* pausedAtJobLimit(running.value.job, behavior, onMessageWaits)) {
    return { _tag: "JobLimitReached" } satisfies JobTurnOpening;
  }
  return yield* runOfPart(partRun, running.value, behavior);
});

export const failPart = Effect.fnUntraced(function* failPart(partRun: PartRun) {
  const { parts } = yield* BackgroundJobs;
  if (yield* parts.end(partRun, { status: "failed" })) {
    yield* (yield* TurnProgress).forgetSettled([partEventIdOf(partRun)]);
    yield* wakeJobAfterPart(partRun.jobId);
  }
});
