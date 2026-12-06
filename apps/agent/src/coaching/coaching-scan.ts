import type { RoutineSeries } from "./coaching-series.ts";
import { rankOf } from "./coaching-signal.ts";
import type { CoachingSignal } from "./coaching-signal.ts";
import {
  logTimeSignalsOf,
  missedWeekdaySignalsOf,
} from "./friction-signals.ts";
import { newMetricSignalsOf } from "./new-metric-signals.ts";
import { patternSignalsOf } from "./pattern-signals.ts";
import { progressionSignalsOf } from "./progression-signals.ts";
import { targetSignalsOf } from "./target-signals.ts";
import { trendSignalsOf } from "./trend-signals.ts";

const signalsOfRoutine = (series: RoutineSeries, today: string) => [
  ...targetSignalsOf(series, today),
  ...progressionSignalsOf(series),
  ...logTimeSignalsOf(series, today),
  ...missedWeekdaySignalsOf(series, today),
  ...trendSignalsOf(series, today),
  ...newMetricSignalsOf(series),
];

export const byRank = (left: CoachingSignal, right: CoachingSignal) =>
  rankOf(left.kind) - rankOf(right.kind) || left.key.localeCompare(right.key);

export const suggestionsOf = (
  all: readonly RoutineSeries[],
  today: string
): readonly CoachingSignal[] =>
  [
    ...all.flatMap((series) => signalsOfRoutine(series, today)),
    ...patternSignalsOf(all, today),
  ].toSorted(byRank);
