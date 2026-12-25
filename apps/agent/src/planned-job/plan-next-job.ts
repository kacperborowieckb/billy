import { Cause, DateTime, Effect, Option } from "effect";

import { holdsOperatorSecret } from "../approval/draft-approval.ts";
import { BackgroundJobs } from "../background-job/background-jobs.ts";
import { raisedTrust } from "../background-job/job-trust.ts";
import { jobTurnEventIdOf } from "../background-job/job-turn-event-id.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { GoalPlans } from "../goal-plan/goal-plans.ts";
import { mayUseWebSearch } from "../goal-plan/goal-web-search.ts";
import { runsInALook, workLineOf } from "../goal-work/goal-runs.ts";
import { privateWordsIn } from "../goal-work/private-query-words.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { agentToolServices } from "../personal-agent/agent-tool-services.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import type { SelfStartedCallEnded } from "../personal-agent/self-started-call.ts";
import { wakeReasonOfStop } from "../personal-agent/wake-reason-of-run.ts";
import { askWithoutTools } from "../quiet-look/look-model.ts";
import type { QuietLookRun } from "../quiet-look/look-model.ts";
import { QuietLooks } from "../quiet-look/quiet-looks.ts";
import { webSearchRuleOf } from "../quiet-look/web-search-rule.ts";
import { instantOfLocalDueTime } from "../time/local-due-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { goalSubjectOf } from "../wake-reason/wake-reason-values.ts";
import type { WakeReason } from "../wake-reason/wake-reason-values.ts";
import { WakeReasons } from "../wake-reason/wake-reasons.ts";
import { trustOfEntries } from "../work-log/work-log-entry.ts";
import type { WorkLogEntry } from "../work-log/work-log-entry.ts";
import type { PlannedWork } from "./planned-job.ts";
import { PlannedJobs } from "./planned-jobs.ts";
import { planningInstructions } from "./planning-instructions.ts";
import { decodePlanningAnswer } from "./planning-request-schema.ts";
import type { JobInAnswer } from "./planning-request-schema.ts";
import {
  isFinding,
  planningRequestText,
  shownPlannedJobsOf,
} from "./planning-request.ts";
import type { PlanningFacts } from "./planning-request.ts";
import { goalToPlanOf } from "./planning-sources.ts";
import type { GoalToPlan } from "./planning-sources.ts";
import { shownRecordsAreStored } from "./shown-records.ts";

type PlanningRun = QuietLookRun;

const ownerTextOf = ({ plan, entries }: PlanningFacts, job: JobInAnswer) =>
  [
    plan.goal,
    plan.why,
    plan.doneWhen,
    plan.nextStep,
    plan.billyCan,
    ...entries.map(workLineOf),
    job.task,
    job.reason,
  ].join("\n");

const trustOfShown = (facts: PlanningFacts) => {
  let trust = trustOfEntries(facts.entries);
  for (const planned of shownPlannedJobsOf(facts)) {
    trust = raisedTrust(trust, planned.trust);
  }
  return trust;
};

const recordIdsOfShown = (facts: PlanningFacts) => [
  ...new Set([
    ...facts.entries.map(({ entryId }) => entryId),
    ...shownPlannedJobsOf(facts).flatMap(({ plannedJobId, recordIds }) => [
      plannedJobId,
      ...recordIds,
    ]),
  ]),
];

const workOfAnswer = Effect.fnUntraced(function* workOfAnswer(
  job: JobInAnswer | null,
  facts: PlanningFacts,
  {
    timeZone,
    redactor,
  }: Pick<OwnerMessageToolServices, "redactor"> & Pick<PlanningRun, "timeZone">
) {
  if (job === null) {
    return Option.none<PlannedWork>();
  }
  const { entries, kinds } = facts;
  const now = yield* DateTime.now;
  const dueAt = instantOfLocalDueTime(job.dueAt, timeZone).pipe(
    Option.filter((due) => DateTime.isGreaterThan(due, now))
  );
  const shownFindings = new Set(
    entries.filter(isFinding).map(({ entryId }) => entryId)
  );
  const isUsable =
    kinds.includes(job.help) &&
    job.findings.every((id) => shownFindings.has(id)) &&
    !holdsOperatorSecret(redactor, job);
  return Option.map(isUsable ? dueAt : Option.none(), (due): PlannedWork => ({
    task: job.task,
    reason: job.reason,
    kind: job.help,
    privateWords: privateWordsIn(job.privateWords, ownerTextOf(facts, job)),
    findingIds: [...new Set(job.findings)],
    dueAt: DateTime.formatIso(due),
    trust: {
      ...trustOfShown(facts),
      trustLevel: "owner",
      gotUntrustedFileText: false,
    },
    recordIds: recordIdsOfShown(facts),
  }));
});

const factsOf = Effect.fnUntraced(function* factsOf(
  { behavior }: PlanningRun,
  { workLog, plannedJobs }: OwnerMessageToolServices,
  { plan, kinds, missed }: GoalToPlan
) {
  return {
    plan,
    kinds,
    missed,
    entries: yield* workLog.newestWithin(
      plan.goalPlanId,
      behavior.jobNotepadMaxCharacters
    ),
    stopped: yield* plannedJobs.newestOf(
      plan.goalPlanId,
      ["stopped"],
      runsInALook
    ),
  } satisfies PlanningFacts;
});

const askForJob = Effect.fnUntraced(function* askForJob(
  run: PlanningRun,
  services: OwnerMessageToolServices,
  facts: PlanningFacts
) {
  const answer = yield* askWithoutTools(
    run,
    planningInstructions,
    planningRequestText(facts, {
      now: yield* DateTime.now,
      timeZone: run.timeZone,
    })
  ).pipe(Effect.flatMap((text) => Effect.option(decodePlanningAnswer(text))));
  const work = yield* workOfAnswer(
    Option.getOrElse(answer, () => ({ job: null })).job,
    facts,
    { timeZone: run.timeZone, redactor: services.redactor }
  );
  if (Option.isNone(work)) {
    return work;
  }
  return mayUseWebSearch(yield* webSearchRuleOf(run, services, facts.plan))
    ? work
    : Option.none<PlannedWork>();
});

interface PlanningResult {
  readonly facts: PlanningFacts;
  readonly work: Option.Option<PlannedWork>;
}

const keepPlannedJob = Effect.fnUntraced(function* keepPlannedJob(
  { event: { eventId } }: PlanningRun,
  { plan, subject }: GoalToPlan,
  { facts, work }: PlanningResult
) {
  const { database } = yield* AgentStorage;
  const goalPlans = yield* GoalPlans;
  const plannedJobs = yield* PlannedJobs;
  const looks = yield* QuietLooks;
  const reasons = yield* WakeReasons;
  const { goalPlanId, version } = plan;
  yield* database.transaction(() =>
    Effect.gen(function* keepPlannedJobEffect() {
      if (
        !(yield* goalPlans.isUnchangedSince({ goalPlanId, version })) ||
        !(yield* shownRecordsAreStored(facts)) ||
        Option.isSome(yield* plannedJobs.openOf(goalPlanId))
      ) {
        return;
      }
      if (Option.isSome(work)) {
        yield* plannedJobs.plan({ ...work.value, goalPlanId, eventId });
        yield* reasons.end(eventId, [goalSubjectOf(goalPlanId)], "planned");
      }
      yield* looks.markSeen([subject]);
    })
  );
});

const wakeReasonOfEarlyEnd = ({ result }: SelfStartedCallEnded) => {
  switch (result) {
    case "cost_budget": {
      return Effect.succeed<WakeReason>("budget");
    }
    case "cost_limit": {
      return Effect.succeed<WakeReason>("cost_limit");
    }
    case "stopped": {
      return wakeReasonOfStop;
    }
    default: {
      return result satisfies never;
    }
  }
};

const planFor = Effect.fnUntraced(function* planFor(
  run: PlanningRun,
  services: OwnerMessageToolServices,
  goal: GoalToPlan
) {
  const endWith = Effect.fnUntraced(function* endWith(reason: WakeReason) {
    yield* (yield* WakeReasons).end(
      run.event.eventId,
      [goalSubjectOf(goal.plan.goalPlanId)],
      reason
    );
  });
  const facts = yield* factsOf(run, services, goal);
  yield* askForJob(run, services, facts).pipe(
    Effect.flatMap((work) => keepPlannedJob(run, goal, { facts, work })),
    Effect.catchTag("SelfStartedCallEnded", (ended) =>
      wakeReasonOfEarlyEnd(ended).pipe(Effect.flatMap(endWith))
    )
  );
});

const unlessItFails = <Failure, Needs>(
  planning: Effect.Effect<void, Failure, Needs>
) =>
  planning.pipe(
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.failCause(cause)
        : Effect.logWarning("Billy could not plan the next job", cause)
    )
  );

export const planJobInLook = Effect.fnUntraced(function* planJobInLook(
  run: PlanningRun
) {
  const services = { ...(yield* agentToolServices), behavior: run.behavior };
  const goal = yield* goalToPlanOf(services, () => true);
  if (Option.isSome(goal)) {
    yield* planFor(run, services, goal.value);
  }
}, unlessItFails);

const endedInAJob = (newestRun: WorkLogEntry | undefined) =>
  newestRun !== undefined && newestRun.jobId !== null;

const lastEventIdOf = Effect.fnUntraced(function* lastEventIdOf(jobId: string) {
  const job = yield* (yield* BackgroundJobs).byId(jobId);
  return Option.map(job, ({ stepsDone }) =>
    jobTurnEventIdOf(jobId, Math.max(1, stepsDone))
  );
});

export const planJobAfterJob = Effect.fnUntraced(function* planJobAfterJob(
  behavior: BehaviorConfig
) {
  const timeZone = yield* ownerTimeZone(behavior);
  const services = { ...(yield* agentToolServices), behavior };
  const goal = yield* goalToPlanOf(services, endedInAJob);
  const jobId = Option.getOrUndefined(goal)?.newestRun?.jobId ?? undefined;
  if (Option.isNone(timeZone) || Option.isNone(goal) || jobId === undefined) {
    return;
  }
  const eventId = yield* lastEventIdOf(jobId);
  if (Option.isSome(eventId)) {
    yield* planFor(
      { behavior, event: { eventId: eventId.value }, timeZone: timeZone.value },
      services,
      goal.value
    );
  }
}, unlessItFails);
