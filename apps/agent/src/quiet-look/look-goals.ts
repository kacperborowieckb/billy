import { Option } from "effect";

import {
  couldHaveGoalJob,
  isKeptFromJobsByTrust,
} from "../goal-job/choose-goal-job.ts";
import type { GoalJobBar } from "../goal-job/choose-goal-job.ts";
import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import type { WakeReason } from "../wake-reason/wake-reason-values.ts";
import { lookNewsOf } from "./look-news.ts";
import type { LookNews, LookSources } from "./look-news.ts";

export interface LookedGoals {
  readonly inLook: readonly string[];
  readonly withNews: ReadonlySet<string>;
  readonly keptFromJobs: ReadonlyMap<string, WakeReason>;
}

const goalsWithNewsOf = (
  { plans }: LookSources,
  news: readonly LookNews[]
): ReadonlySet<string> =>
  new Set(
    news.some(({ goalPlanId }) => goalPlanId === undefined)
      ? plans.map(({ goalPlanId }) => goalPlanId)
      : news.flatMap(({ goalPlanId }) => goalPlanId ?? [])
  );

const goalsKeptFromJobs = (
  sources: LookSources,
  jobBar: Option.Option<GoalJobBar>
): ReadonlyMap<string, WakeReason> => {
  const newsForJobs = lookNewsOf(sources, { mayStartJob: true });
  const isKept = (plan: GoalPlan) =>
    Option.isSome(jobBar)
      ? couldHaveGoalJob(plan, sources, newsForJobs)
      : isKeptFromJobsByTrust(plan, sources, newsForJobs);
  const reason = Option.getOrElse(jobBar, () => "not_trusted" as const);
  return new Map(
    sources.plans
      .filter(isKept)
      .map(({ goalPlanId }) => [goalPlanId, reason] as const)
  );
};

export const lookedGoalsOf = (
  sources: LookSources,
  news: readonly LookNews[],
  jobBar: Option.Option<GoalJobBar>
): LookedGoals => ({
  inLook: sources.plans.map(({ goalPlanId }) => goalPlanId),
  withNews: goalsWithNewsOf(sources, news),
  keptFromJobs: goalsKeptFromJobs(sources, jobBar),
});
