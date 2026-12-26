import { DateTime, Effect, Option } from "effect";

import type { GoalJobKind } from "../goal-lesson/goal-lesson-values.ts";
import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import { hasRunningJob, openJobKindsOf } from "../goal-work/choose-goal-job.ts";
import { jobsByGoalIn, oldestJobFirst } from "../goal-work/goal-jobs.ts";
import {
  failedRunToTryAgain,
  failuresBeforeRest,
  runsSinceChange,
} from "../goal-work/goal-runs.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import { goalBackOffOf, isInQuietWeek } from "../quiet-look/goal-back-off.ts";
import type { GoalHelp } from "../quiet-look/goal-help.ts";
import { helpsOfGoal } from "../quiet-look/look-sources.ts";
import { daysBetweenLooksAtAnUnchangedGoal } from "../quiet-look/quiet-look-values.ts";
import { QuietLooks } from "../quiet-look/quiet-looks.ts";
import type { LookSubject, SeenSubject } from "../quiet-look/quiet-looks.ts";
import type { WorkLogEntry } from "../work-log/work-log-entry.ts";
import type { PlannedJob } from "./planned-job.ts";
import { planningBarOf } from "./planning-gate.ts";

export interface GoalToPlan {
  readonly plan: GoalPlan;
  readonly kinds: readonly GoalJobKind[];
  readonly newestRun: WorkLogEntry | undefined;
  readonly missed: PlannedJob | undefined;
  readonly subject: LookSubject;
}

const isInBackOff = (
  plan: GoalPlan,
  helps: readonly GoalHelp[],
  now: DateTime.Utc
) => {
  const backOff = goalBackOffOf(helpsOfGoal(helps, plan));
  return backOff._tag === "IgnoredAgain" || isInQuietWeek(backOff, now);
};

const restsAfter = (newestFirst: readonly WorkLogEntry[]) => {
  const newest = newestFirst[0]?.outcome;
  return (
    newest === "stopped" ||
    (newest === "failed" && failedRunToTryAgain(newestFirst) === undefined)
  );
};

const subjectOf = ({
  plan: { goalPlanId, version },
  newestRun,
  missed,
}: Omit<GoalToPlan, "kinds" | "subject">): LookSubject => ({
  subject: `next-job:${goalPlanId}`,
  state: [
    `version ${version}`,
    `run ${newestRun?.recordedAt ?? "none"}`,
    `missed ${missed?.changedAt ?? "none"}`,
  ].join(", "),
});

const isSeen = (
  { subject, state }: LookSubject,
  seen: ReadonlyMap<string, SeenSubject>,
  now: DateTime.Utc
) => {
  const earlier = seen.get(subject);
  return (
    earlier?.state === state &&
    DateTime.isLessThan(
      now,
      DateTime.add(DateTime.makeUnsafe(earlier.seenAt), {
        days: daysBetweenLooksAtAnUnchangedGoal,
      })
    )
  );
};

export type GoalFilter = (newestRun: WorkLogEntry | undefined) => boolean;

export const goalToPlanOf = Effect.fnUntraced(function* goalToPlanOf(
  {
    goalPlans,
    goalHelps,
    plannedJobs,
    webSearch,
    workLog,
  }: OwnerMessageToolServices,
  accepts: GoalFilter
) {
  const now = yield* DateTime.now;
  const helps = yield* goalHelps.all;
  const jobsByGoal = yield* jobsByGoalIn((yield* AgentStorage).database);
  const seen = yield* (yield* QuietLooks).seen;
  for (const plan of oldestJobFirst(yield* goalPlans.list, jobsByGoal)) {
    const kinds = openJobKindsOf(plan, {
      helps,
      now,
      webSearchIsOn: webSearch.isOn,
    });
    if (
      planningBarOf(plan, kinds) !== undefined ||
      hasRunningJob(plan, { jobsByGoal }) ||
      isInBackOff(plan, helps, now) ||
      Option.isSome(yield* plannedJobs.openOf(plan.goalPlanId))
    ) {
      continue;
    }
    const runs = yield* workLog.newestEndsOf(
      plan.goalPlanId,
      failuresBeforeRest
    );
    const [newestRun] = runs;
    if (!accepts(newestRun) || restsAfter(runsSinceChange(plan, runs))) {
      continue;
    }
    const [missed] = yield* plannedJobs.newestOf(
      plan.goalPlanId,
      ["missed"],
      1
    );
    const subject = subjectOf({ plan, newestRun, missed });
    if (!isSeen(subject, seen, now)) {
      return Option.some<GoalToPlan>({
        plan,
        kinds,
        newestRun,
        missed,
        subject,
      });
    }
  }
  return Option.none<GoalToPlan>();
});
