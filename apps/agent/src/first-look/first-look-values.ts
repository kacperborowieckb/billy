export const firstLookOutcomes = [
  "reported",
  "failed",
  "not_delivered",
  "cost_limit",
  "no_service_left",
] as const;

export type FirstLookOutcome = (typeof firstLookOutcomes)[number];

export const maxFirstLookOffers = 1;
