import { Data, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { mayBillyWorkOn } from "../goal-work/live-goal-work.ts";
import { isRunHeld } from "../own-work/own-work-state.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { factsOfJob } from "../run-tools/facts-of-run.ts";
import type { Schedule } from "../schedule/schedule.ts";
import type { StoredTrigger } from "../trigger/triggers.ts";
import type {
  WakeReason,
  WakeSubject,
} from "../wake-reason/wake-reason-values.ts";
import { WakeReasons } from "../wake-reason/wake-reasons.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import { isBudgetSpent } from "./job-budget.ts";
import { ownWordsOf } from "./job-start.ts";
import type { JobStartParts } from "./job-start.ts";

export type JobSubject =
  | { readonly origin: "owner_message"; readonly burst: Burst }
  | {
      readonly origin: "owner_message";
      readonly page: { readonly pageId: string; readonly goal: string };
    }
  | {
      readonly origin: "schedule";
      readonly schedule: Pick<
        Schedule,
        "scheduleId" | "action" | "promptOrigin"
      >;
    }
  | {
      readonly origin: "trigger";
      readonly trigger: Pick<StoredTrigger, "triggerId" | "state" | "goal">;
    }
  | {
      readonly origin: "goal_plan";
      readonly plan: Pick<
        GoalPlan,
        "goal" | "goalPlanId" | "state" | "webSearch"
      >;
    };

export interface JobRequest extends JobStartParts {
  readonly subject: JobSubject;
  readonly startEventId: string;
  readonly askedInEventId?: string | undefined;
}

export type JobRefusal =
  | "no_consent"
  | "paused"
  | "budget_spent"
  | "already_running"
  | "no_free_place"
  | "not_started";

export class JobRefused extends Data.TaggedError("JobRefused")<{
  readonly reason: JobRefusal;
}> {}

const approvedGoalOf = (subject: JobSubject): Option.Option<string> => {
  switch (subject.origin) {
    case "owner_message": {
      return "page" in subject
        ? Option.some(subject.page.goal)
        : ownWordsOf(subject.burst);
    }
    case "schedule": {
      const { action, promptOrigin } = subject.schedule;
      return action._tag === "RunPrompt" && promptOrigin === "owner_asked"
        ? Option.some(action.prompt)
        : Option.none();
    }
    case "trigger": {
      const { state, goal } = subject.trigger;
      return state === "stopped" ? Option.none() : Option.some(goal);
    }
    case "goal_plan": {
      const { plan } = subject;
      return mayBillyWorkOn(plan) ? Option.some(plan.goal) : Option.none();
    }
    default: {
      return subject satisfies never;
    }
  }
};

const subjectIdOf = (
  subject: Exclude<JobSubject, { readonly origin: "owner_message" }>
) => {
  switch (subject.origin) {
    case "schedule": {
      return subject.schedule.scheduleId;
    }
    case "trigger": {
      return subject.trigger.triggerId;
    }
    case "goal_plan": {
      return subject.plan.goalPlanId;
    }
    default: {
      return subject satisfies never;
    }
  }
};

const placeOf = (subject: JobSubject, behavior: BehaviorConfig) => {
  if (subject.origin === "owner_message") {
    return {
      origin: subject.origin,
      ...("page" in subject ? { subjectId: subject.page.pageId } : {}),
      maxRunningJobs: behavior.maxRunningBackgroundJobs,
    };
  }
  return {
    origin: subject.origin,
    subjectId: subjectIdOf(subject),
    maxRunningJobs: behavior.maxRunningOwnBackgroundJobs,
  };
};

const wakeSubjectOf = (
  subject: JobSubject,
  startEventId: string
): WakeSubject =>
  subject.origin === "owner_message"
    ? { kind: "chat", id: startEventId }
    : { kind: subject.origin, id: subjectIdOf(subject) };

export const wakeReasonOfRefusal = {
  no_consent: "no_consent",
  paused: "paused",
  budget_spent: "budget",
  already_running: "already_running",
  no_free_place: "no_free_place",
  not_started: "job_not_started",
} satisfies Record<JobRefusal, WakeReason>;

const logUnexpected = (failure: { readonly _tag: string }) =>
  failure._tag === "JobRefused"
    ? Effect.void
    : Effect.logError("A Background Job was not started", failure);

const startJobOfSubject = Effect.fnUntraced(
  function* startJobOfSubject(
    {
      subject,
      startEventId,
      askedInEventId,
      data,
      trust,
      recordIds,
    }: JobRequest,
    behavior: BehaviorConfig
  ) {
    const goal = approvedGoalOf(subject);
    if (Option.isNone(goal)) {
      return yield* new JobRefused({ reason: "no_consent" });
    }
    if (yield* isRunHeld(factsOfJob[subject.origin].startedBy)) {
      return yield* new JobRefused({ reason: "paused" });
    }
    if (yield* isBudgetSpent(subject.origin, behavior)) {
      return yield* new JobRefused({ reason: "budget_spent" });
    }
    return yield* (yield* BackgroundJobs).start({
      place: placeOf(subject, behavior),
      startEventId,
      askedInEventId,
      context: { ...data, goal: goal.value },
      trust,
      recordIds,
    });
  },
  Effect.catchTags({
    TooManyRunningJobs: () =>
      Effect.fail(new JobRefused({ reason: "no_free_place" })),
    SubjectHasRunningJob: () =>
      Effect.fail(new JobRefused({ reason: "already_running" })),
  }),
  Effect.tapError(logUnexpected),
  Effect.mapError((failure) =>
    failure._tag === "JobRefused"
      ? failure
      : new JobRefused({ reason: "not_started" })
  )
);

export const startJob = Effect.fnUntraced(function* startJob(
  request: JobRequest,
  behavior: BehaviorConfig
) {
  const reasons = yield* WakeReasons;
  const { subject, startEventId } = request;
  const record = (reason: WakeReason) =>
    reasons
      .recordJobStart(
        startEventId,
        wakeSubjectOf(subject, startEventId),
        reason
      )
      .pipe(Effect.orDie);
  return yield* startJobOfSubject(request, behavior).pipe(
    Effect.tapError(({ reason }) => record(wakeReasonOfRefusal[reason])),
    Effect.tap(record("job_started"))
  );
});
