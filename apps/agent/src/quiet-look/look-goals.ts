import { isKeptFromJobsByTrust } from "../goal-job/choose-goal-job.ts";
import type { LookNews, LookSources } from "./look-news.ts";

export interface LookedGoals {
  readonly inLook: readonly string[];
  readonly withNews: ReadonlySet<string>;
  readonly keptFromJobs: ReadonlySet<string>;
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

export const lookedGoalsOf = (
  sources: LookSources,
  news: readonly LookNews[],
  mayStartJob: boolean
): LookedGoals => ({
  inLook: sources.plans.map(({ goalPlanId }) => goalPlanId),
  withNews: goalsWithNewsOf(sources, news),
  keptFromJobs: new Set(
    sources.plans
      .filter(
        (plan) => mayStartJob && isKeptFromJobsByTrust(plan, sources, news)
      )
      .map(({ goalPlanId }) => goalPlanId)
  ),
});
