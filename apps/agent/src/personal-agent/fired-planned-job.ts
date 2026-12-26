import { DateTime, Effect, Option } from "effect";

import { BackgroundJobs } from "../background-job/background-jobs.ts";
import { jobRetryMinutes } from "../background-job/job-alarm.ts";
import { budgetResetOf } from "../background-job/job-budget.ts";
import type { JobWakeData } from "../background-job/job-start-context.ts";
import { raisedTrust } from "../background-job/job-trust.ts";
import { startJob } from "../background-job/start-job.ts";
import type { JobRefusal } from "../background-job/start-job.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { markUntrustedFileText } from "../file/file-text.ts";
import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { mayUseWebSearch } from "../goal-plan/goal-web-search.ts";
import { openJobKindsOf } from "../goal-work/choose-goal-job.ts";
import { markUntrustedContent } from "../notes/note.ts";
import type { PlannedJob } from "../planned-job/planned-job.ts";
import { PlannedJobs } from "../planned-job/planned-jobs.ts";
import {
  planningBarOf,
  wakeReasonOfBar,
} from "../planned-job/planning-gate.ts";
import { webSearchRuleOf } from "../quiet-look/web-search-rule.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { goalSubjectOf } from "../wake-reason/wake-reason-values.ts";
import type { WakeReason } from "../wake-reason/wake-reason-values.ts";
import { WakeReasons } from "../wake-reason/wake-reasons.ts";
import {
  keyCoveredByTrustOf,
  trustOfEntries,
} from "../work-log/work-log-entry.ts";
import type { WorkLogEntry } from "../work-log/work-log-entry.ts";
import { agentToolServices } from "./agent-tool-services.ts";
import { deliverMessageAfterLook, settleLook } from "./fired-quiet-look.ts";
import type { FiredQuietLook } from "./goal-message.ts";
import { Inbox } from "./inbox.ts";
import { reachedCostLimit } from "./owner-cost-limit-gate.ts";
import type { OwnerMessageToolServices } from "./owner-message-tool-services.ts";
import { TurnProgress } from "./turn-progress.ts";
import { wakeReasonOfStop } from "./wake-reason-of-run.ts";

type FiredPlannedJob = FiredQuietLook;

type PlannedJobSchedule = Schedule & {
  readonly action: Extract<Schedule["action"], { _tag: "PlannedJob" }>;
};

export const isPlannedJobSchedule = (
  schedule: Schedule
): schedule is PlannedJobSchedule => schedule.action._tag === "PlannedJob";

type FireEnd =
  | { readonly _tag: "Started" }
  | { readonly _tag: "Closed"; readonly reason?: WakeReason }
  | { readonly _tag: "Missed" }
  | {
      readonly _tag: "Later";
      readonly dueAt: DateTime.Utc;
      readonly reason?: WakeReason;
    };

const markedTextOf = (entry: WorkLogEntry) => {
  const { text, trust } = entry;
  const findingKey = keyCoveredByTrustOf(entry);
  const found = [
    ...(findingKey === null ? [] : [`key ${JSON.stringify(findingKey)}`]),
    ...(text === null ? [] : [text]),
  ].join(": ");
  if (trust.gotUntrustedFileText) {
    return markUntrustedFileText(found);
  }
  return trust.trustLevel === "untrusted" ? markUntrustedContent(found) : found;
};

const wakeDataOfFinding = (entry: WorkLogEntry): JobWakeData => ({
  source: "the Work Log of this goal",
  trustLevel: entry.trust.trustLevel,
  text: `Finding ${entry.entryId}, ${entry.isNew === true ? "new" : "seen before"}, recorded at ${entry.recordedAt}\n${markedTextOf(entry)}`,
});

const inAWhile = DateTime.now.pipe(
  Effect.map((now) => DateTime.add(now, { minutes: jobRetryMinutes }))
);

const nextFreeTime = Effect.fnUntraced(function* nextFreeTime(
  behavior: BehaviorConfig
) {
  const budgetReset = yield* budgetResetOf("goal_plan", behavior);
  const resetsAt = budgetReset ?? (yield* reachedCostLimit(behavior))?.resetsAt;
  return resetsAt === undefined
    ? yield* inAWhile
    : DateTime.makeUnsafe(resetsAt);
});

const endOfRefusal = Effect.fnUntraced(function* endOfRefusal(
  reason: JobRefusal,
  behavior: BehaviorConfig
): Effect.fn.Return<
  FireEnd,
  unknown,
  Effect.Services<ReturnType<typeof nextFreeTime>>
> {
  switch (reason) {
    case "no_consent": {
      return { _tag: "Closed" };
    }
    case "paused":
    case "already_running": {
      return { _tag: "Missed" };
    }
    case "budget_spent": {
      return { _tag: "Later", dueAt: yield* nextFreeTime(behavior) };
    }
    case "no_free_place":
    case "not_started": {
      return { _tag: "Later", dueAt: yield* inAWhile };
    }
    default: {
      return reason satisfies never;
    }
  }
});

interface JobToStart {
  readonly planned: PlannedJob;
  readonly plan: GoalPlan;
}

const startPlannedJob = Effect.fnUntraced(function* startPlannedJob(
  { behavior, event: { eventId } }: FiredPlannedJob,
  { workLog }: OwnerMessageToolServices,
  { planned, plan }: JobToStart
) {
  const { goalPlanId } = plan;
  const findings = (yield* workLog.byIds(planned.findingIds)).filter(
    ({ subject }) => subject.id === goalPlanId
  );
  return yield* startJob(
    {
      subject: { origin: "goal_plan", plan },
      startEventId: eventId,
      data: {
        forwards: [],
        fileIds: [],
        wakeData: findings.map(wakeDataOfFinding),
        plannedTask: {
          text: planned.task,
          trustLevel: planned.trust.trustLevel,
        },
        goalWork: {
          kind: planned.kind,
          doneWhen: plan.doneWhen,
          privateWords: planned.privateWords,
        },
      },
      trust: raisedTrust(planned.trust, trustOfEntries(findings)),
      recordIds: [
        goalPlanId,
        planned.plannedJobId,
        ...planned.recordIds,
        ...findings.map(({ entryId }) => entryId),
      ],
    },
    behavior
  ).pipe(
    Effect.as<FireEnd>({ _tag: "Started" }),
    Effect.catchTag("JobRefused", ({ reason }) =>
      endOfRefusal(reason, behavior)
    )
  );
});

const ruleOrLater = Effect.fnUntraced(function* ruleOrLater(
  { behavior, event }: FiredPlannedJob,
  services: OwnerMessageToolServices,
  plan: GoalPlan
) {
  const timeZone = yield* ownerTimeZone(behavior);
  if (plan.webSearch !== undefined || Option.isNone(timeZone)) {
    return { rule: plan.webSearch };
  }
  return yield* webSearchRuleOf(
    { behavior, event, timeZone: timeZone.value },
    services,
    plan
  ).pipe(
    Effect.map((rule) => ({ rule })),
    Effect.catchTag("SelfStartedCallEnded", ({ result }) =>
      Effect.gen(function* laterEffect() {
        const later: FireEnd =
          result === "stopped"
            ? {
                _tag: "Later",
                dueAt: yield* inAWhile,
                reason: yield* wakeReasonOfStop,
              }
            : {
                _tag: "Later",
                dueAt: yield* nextFreeTime(behavior),
                reason: result === "cost_budget" ? "budget" : "cost_limit",
              };
        return { later };
      })
    )
  );
});

const endOfFire = Effect.fnUntraced(function* endOfFire(
  fired: FiredPlannedJob,
  services: OwnerMessageToolServices,
  planned: PlannedJob
): Effect.fn.Return<
  FireEnd,
  unknown,
  | Effect.Services<ReturnType<typeof ruleOrLater>>
  | Effect.Services<ReturnType<typeof startPlannedJob>>
> {
  const plan = Option.getOrUndefined(
    yield* services.goalPlans.byId(planned.goalPlanId)
  );
  if (plan === undefined) {
    return { _tag: "Closed" };
  }
  const kinds = openJobKindsOf(plan, {
    helps: yield* services.goalHelps.all,
    now: yield* DateTime.now,
    webSearchIsOn: services.webSearch.isOn,
  });
  const bar = planningBarOf(
    plan,
    kinds.filter((kind) => kind === planned.kind)
  );
  if (bar !== undefined) {
    return { _tag: "Closed", reason: wakeReasonOfBar[bar] };
  }
  const answer = yield* ruleOrLater(fired, services, plan);
  if ("later" in answer) {
    return answer.later;
  }
  return mayUseWebSearch(answer.rule)
    ? yield* startPlannedJob(fired, services, {
        planned,
        plan: { ...plan, webSearch: answer.rule },
      })
    : { _tag: "Closed", reason: "no_consent" };
});

const keepEnd = Effect.fnUntraced(function* keepEnd(
  { event }: FiredPlannedJob,
  planned: PlannedJob,
  end: FireEnd
) {
  const { eventId } = event;
  const plannedJobs = yield* PlannedJobs;
  if ("reason" in end && end.reason !== undefined) {
    yield* (yield* WakeReasons).end(
      eventId,
      [goalSubjectOf(planned.goalPlanId)],
      end.reason
    );
  }
  switch (end._tag) {
    case "Started": {
      yield* plannedJobs.markStarted(planned.plannedJobId, eventId);
      break;
    }
    case "Missed": {
      yield* plannedJobs.markMissed(planned.plannedJobId);
      break;
    }
    case "Closed": {
      yield* plannedJobs.end(planned, "closed", eventId);
      break;
    }
    case "Later": {
      yield* plannedJobs.move(planned, end.dueAt, eventId);
      yield* (yield* Inbox).markDone([event]);
      yield* (yield* TurnProgress).forgetSettled([eventId]);
      return;
    }
    default: {
      return end satisfies never;
    }
  }
  yield* settleLook(event);
});

const beginEarlierJob = Effect.fnUntraced(function* beginEarlierJob(
  eventId: string
) {
  const jobs = yield* BackgroundJobs;
  const earlier = Option.getOrUndefined(yield* jobs.ofStartEvent(eventId));
  if (earlier?.status === "running") {
    yield* jobs.beginOnce(earlier.jobId);
  }
  return earlier !== undefined;
});

const runPlannedJob = Effect.fnUntraced(function* runPlannedJob(
  fired: FiredPlannedJob,
  { action: { plannedJobId } }: PlannedJobSchedule
) {
  const services = { ...(yield* agentToolServices), behavior: fired.behavior };
  const { event } = fired;
  const planned = yield* services.plannedJobs.byId(plannedJobId);
  if (yield* beginEarlierJob(event.eventId)) {
    yield* services.plannedJobs.markStarted(plannedJobId, event.eventId);
    yield* settleLook(event);
    return;
  }
  if (Option.isNone(planned) || planned.value.state !== "open") {
    yield* settleLook(event);
    return;
  }
  yield* keepEnd(
    fired,
    planned.value,
    yield* endOfFire(fired, services, planned.value)
  );
});

const missPlannedJob = Effect.fnUntraced(function* missPlannedJob(
  eventId: string,
  { action: { plannedJobId } }: PlannedJobSchedule
) {
  const { plannedJobs } = yield* agentToolServices;
  const planned = yield* plannedJobs.byId(plannedJobId);
  if (Option.isSome(planned) && planned.value.state === "open") {
    yield* plannedJobs.markMissed(plannedJobId);
    yield* (yield* WakeReasons).end(
      eventId,
      [goalSubjectOf(planned.value.goalPlanId)],
      "paused"
    );
  }
});

export const handleFiredPlannedJob = Effect.fnUntraced(
  function* handleFiredPlannedJob(
    fired: FiredPlannedJob,
    schedule: PlannedJobSchedule,
    { mayRun, stillDue }: { mayRun: boolean; stillDue: boolean }
  ) {
    if (!stillDue && mayRun) {
      yield* deliverMessageAfterLook(fired, schedule);
    } else if (mayRun) {
      yield* runPlannedJob(fired, schedule);
    } else if (stillDue) {
      yield* missPlannedJob(fired.event.eventId, schedule);
    }
  }
);
