import type { Option } from "effect";

import { addDays, daysFromTo, weekStartOf } from "../routine/routine-period.ts";
import {
  donePeriodsOf,
  mainMeasureOf,
  measureBetween,
  measureName,
  measureUnitText,
  targetMeasureOf,
} from "./coaching-series.ts";
import type { RoutineSeries } from "./coaching-series.ts";
import type { CoachingSignal } from "./coaching-signal.ts";
import { loweredTargetChangeOf } from "./target-signals.ts";

export interface ReviewTarget {
  readonly perWeek: number;
  readonly thisWeek: number;
  readonly unit: string;
  readonly hit: boolean;
}

export interface RoutineWeek {
  readonly routineId: string;
  readonly name: string;
  readonly doneDays: number;
  readonly daysSoFar: number;
  readonly streak: number;
  readonly measure: string;
  readonly unit: string;
  readonly thisWeek: number;
  readonly lastWeek: number;
  readonly target: ReviewTarget | undefined;
}

export interface ReviewFocus {
  readonly series: RoutineSeries;
  readonly lowerTarget: Option.Option<CoachingSignal>;
}

export interface SundayReview {
  readonly weekStart: string;
  readonly today: string;
  readonly routines: readonly RoutineWeek[];
  readonly focus: ReviewFocus | undefined;
}

export const isSunday = (period: string) =>
  daysFromTo(weekStartOf(period), period) === 7;

const streakUpTo = (done: ReadonlySet<string>, today: string) => {
  let day = done.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (done.has(day)) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
};

const reviewTargetOf = (
  series: RoutineSeries,
  weekStart: string,
  today: string
): ReviewTarget | undefined => {
  const { target } = series;
  if (target === undefined) {
    return undefined;
  }
  const measure = targetMeasureOf(target, series);
  const thisWeek = measureBetween(series, measure, {
    from: weekStart,
    to: today,
  });
  return {
    perWeek: target.perWeek,
    thisWeek,
    unit: measureUnitText(measure),
    hit: thisWeek >= target.perWeek,
  };
};

const routineWeekOf = (
  series: RoutineSeries,
  weekStart: string,
  today: string
): RoutineWeek => {
  const done = donePeriodsOf(series);
  const measure = mainMeasureOf(series);
  const lastWeekStart = addDays(weekStart, -7);
  return {
    routineId: series.routineId,
    name: series.name,
    doneDays: [...done].filter((day) => day >= weekStart && day <= today)
      .length,
    daysSoFar: daysFromTo(weekStart, today),
    streak: streakUpTo(done, today),
    measure: measureName(measure),
    unit: measureUnitText(measure),
    thisWeek: measureBetween(series, measure, { from: weekStart, to: today }),
    lastWeek: measureBetween(series, measure, {
      from: lastWeekStart,
      to: addDays(weekStart, -1),
    }),
    target: reviewTargetOf(series, weekStart, today),
  };
};

const shareOfTarget = ({ target }: RoutineWeek) =>
  target === undefined ? 1 : target.thisWeek / target.perWeek;

const focusOf = (
  all: readonly RoutineSeries[],
  weeks: readonly RoutineWeek[]
): ReviewFocus | undefined => {
  const missed = weeks
    .filter(({ target }) => target !== undefined && !target.hit)
    .toSorted((left, right) => shareOfTarget(left) - shareOfTarget(right));
  const [first] = missed;
  const series = all.find(({ routineId }) => routineId === first?.routineId);
  return first?.target === undefined || series === undefined
    ? undefined
    : {
        series,
        lowerTarget: loweredTargetChangeOf(series, first.target.thisWeek),
      };
};

export const sundayReviewOf = (
  all: readonly RoutineSeries[],
  today: string
): SundayReview => {
  const weekStart = weekStartOf(today);
  const routines = all.map((series) => routineWeekOf(series, weekStart, today));
  return { weekStart, today, routines, focus: focusOf(all, routines) };
};
