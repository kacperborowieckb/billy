import { reasonForNoJob } from "../goal-work/choose-goal-job.ts";
import type { WakeReason } from "../wake-reason/wake-reason-values.ts";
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
  news: readonly LookNews[]
): ReadonlyMap<string, WakeReason> =>
  new Map(
    sources.plans.flatMap((plan) => {
      const reason = reasonForNoJob(plan, sources, news);
      return reason === undefined ? [] : [[plan.goalPlanId, reason] as const];
    })
  );

export const lookedGoalsOf = (
  sources: LookSources,
  news: readonly LookNews[]
): LookedGoals => ({
  inLook: sources.plans.map(({ goalPlanId }) => goalPlanId),
  withNews: goalsWithNewsOf(sources, news),
  keptFromJobs: goalsKeptFromJobs(sources, news),
});
