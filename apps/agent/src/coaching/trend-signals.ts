import { Option } from "effect";

import { addDays } from "../routine/routine-period.ts";
import { roundedAmount } from "../routine/units.ts";
import {
  firstPeriodOf,
  fullWeekStartsBefore,
  mainMeasureOf,
  measureName,
  measureUnitText,
  weekValueOf,
} from "./coaching-series.ts";
import type { RoutineSeries } from "./coaching-series.ts";
import type { CoachingSignal } from "./coaching-signal.ts";

export const trendWeeks = 6;

export const minEntriesForTrend = 8;

export const trendChangeShare = 0.2;

export const plateauChangeShare = 0.03;

const meanOf = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

const directionOf = (change: number, summed: boolean) => {
  if (change >= trendChangeShare) {
    return Option.some("rise");
  }
  if (change <= -trendChangeShare) {
    return Option.some("fall");
  }
  return summed && Math.abs(change) < plateauChangeShare
    ? Option.some("plateau")
    : Option.none();
};

export const trendSignalsOf = (
  series: RoutineSeries,
  today: string
): readonly CoachingSignal[] => {
  const starts = fullWeekStartsBefore(today, trendWeeks);
  const [windowStart] = starts;
  const first = firstPeriodOf(series);
  if (windowStart === undefined || first === undefined || first > windowStart) {
    return [];
  }
  const windowEnd = addDays(windowStart, trendWeeks * 7 - 1);
  const sample = series.entries.filter(
    ({ period }) => period >= windowStart && period <= windowEnd
  ).length;
  if (sample < minEntriesForTrend) {
    return [];
  }
  const measure = mainMeasureOf(series);
  const values = starts.map((start) => weekValueOf(series, measure, start));
  const half = trendWeeks / 2;
  const early = meanOf(values.slice(0, half));
  const late = meanOf(values.slice(half));
  if (early === 0) {
    return [];
  }
  const change = (late - early) / early;
  return Option.toArray(
    Option.map(
      directionOf(change, measure._tag === "Sum"),
      (direction): CoachingSignal => ({
        kind: "trend",
        key: `trend:${series.routineId}:${measureName(measure)}:${direction}`,
        routineId: series.routineId,
        numbers: {
          measure: measureName(measure),
          direction,
          earlyWeeklyAverage: roundedAmount(early),
          lateWeeklyAverage: roundedAmount(late),
          changePercent: Math.round(change * 100),
          weeks: trendWeeks,
          unit: measureUnitText(measure),
        },
      })
    )
  );
};
