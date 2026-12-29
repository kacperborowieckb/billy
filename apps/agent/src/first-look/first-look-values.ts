import type { BehaviorConfig } from "../behavior/behavior-config.ts";

export const firstLookOutcomes = [
  "reported",
  "failed",
  "not_delivered",
  "cost_limit",
  "no_service_left",
] as const;

export type FirstLookOutcome = (typeof firstLookOutcomes)[number];

const maxFirstLookOffers = 1;

export const firstLookBehaviorOf = (behavior: BehaviorConfig) => ({
  ...behavior,
  maxProposalsPerRun: maxFirstLookOffers,
});
