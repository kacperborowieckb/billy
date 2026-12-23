import { Data, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { isRunHeld } from "../own-work/own-work-state.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { scheduledTaskCostSpentTodayUsd } from "../personal-agent/scheduled-task-budget.ts";
import { factsOfJob } from "../run-tools/facts-of-run.ts";
import type { Schedule } from "../schedule/schedule.ts";
import type { StoredTrigger } from "../trigger/triggers.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import { ownWordsOf } from "./job-start.ts";
import type { JobStartParts } from "./job-start.ts";

export type JobSubject =
  | { readonly origin: "owner_message"; readonly burst: Burst }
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
      return ownWordsOf(subject.burst);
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
    default: {
      return subject satisfies never;
    }
  }
};

const placeOf = (subject: JobSubject, behavior: BehaviorConfig) => {
  if (subject.origin === "owner_message") {
    return {
      origin: subject.origin,
      maxRunningJobs: behavior.maxRunningBackgroundJobs,
    };
  }
  return {
    origin: subject.origin,
    subjectId:
      subject.origin === "schedule"
        ? subject.schedule.scheduleId
        : subject.trigger.triggerId,
    maxRunningJobs: behavior.maxRunningOwnBackgroundJobs,
  };
};

export const isScheduledTaskBudgetSpent = (behavior: BehaviorConfig) =>
  scheduledTaskCostSpentTodayUsd(behavior).pipe(
    Effect.map(
      (spentUsd) => spentUsd >= behavior.scheduledTaskDailyCostBudgetUsd
    )
  );

const logUnexpected = (failure: { readonly _tag: string }) =>
  failure._tag === "JobRefused"
    ? Effect.void
    : Effect.logError("A Background Job was not started", failure);

export const startJob = Effect.fnUntraced(
  function* startJob(
    { subject, startEventId, askedInEventId, data, trust }: JobRequest,
    behavior: BehaviorConfig
  ) {
    const goal = approvedGoalOf(subject);
    if (Option.isNone(goal)) {
      return yield* new JobRefused({ reason: "no_consent" });
    }
    if (yield* isRunHeld(factsOfJob[subject.origin].startedBy)) {
      return yield* new JobRefused({ reason: "paused" });
    }
    if (
      subject.origin === "schedule" &&
      (yield* isScheduledTaskBudgetSpent(behavior))
    ) {
      return yield* new JobRefused({ reason: "budget_spent" });
    }
    return yield* (yield* BackgroundJobs).start({
      place: placeOf(subject, behavior),
      startEventId,
      askedInEventId,
      context: { ...data, goal: goal.value },
      trust,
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
