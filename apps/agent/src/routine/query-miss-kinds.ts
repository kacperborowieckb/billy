export const askedMissKinds = [
  "percentile_or_median",
  "correlation",
  "forecast",
  "trend",
  "time_of_day",
  "across_more_routines",
  "text_search",
  "other",
] as const;

export const engineMissKinds = [
  "compare_with_group",
  "streak_by_group",
  "done_rate_by_field",
] as const;

export const scriptMissKinds = [
  "answered_by_script",
  "no_data_no_tracker",
  "no_data_before_first_entry",
] as const;

export const queryMissKinds = [
  ...askedMissKinds,
  ...engineMissKinds,
  ...scriptMissKinds,
] as const;

export type QueryMissKind = (typeof queryMissKinds)[number];

export const cannotComputeYet = "I cannot compute this yet";
