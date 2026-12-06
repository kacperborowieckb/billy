import { Option } from "effect";

import type { WeeklyTarget } from "../routine/routine-manifest.ts";
import { roundedAmount } from "../routine/units.ts";
import {
  fullWeekStartsBefore,
  measureUnitText,
  targetMeasureOf,
  weekValueOf,
} from "./coaching-series.ts";
import type { Measure, RoutineSeries } from "./coaching-series.ts";
import type { CoachingSignal, SuggestionKind } from "./coaching-signal.ts";
import { loweredTargetOf, raisedTargetOf } from "./target-step.ts";

export const weeksHitToRaise = 3;

export const weeksUnderHalfToLower = 2;

export const targetText = (perWeek: number, measure: Measure) => {
  if (measure._tag === "DoneDays") {
    return `${perWeek} ${perWeek === 1 ? "day" : "days"} a week`;
  }
  return `${perWeek} ${measure.unit ?? measure.key} a week`;
};

const targetValuesOf = (target: WeeklyTarget, perWeek: number) => ({
  perWeek,
  ...(target.field === undefined ? {} : { field: target.field }),
});

interface TargetChange {
  readonly kind: Extract<SuggestionKind, "target_raise" | "target_lower">;
  readonly series: RoutineSeries;
  readonly target: WeeklyTarget;
  readonly measure: Measure;
  readonly weeks: readonly number[];
  readonly suggested: number;
}

const targetSignalOf = ({
  kind,
  series,
  target,
  measure,
  weeks,
  suggested,
}: TargetChange): CoachingSignal => {
  const verb = kind === "target_raise" ? "Raise" : "Lower";
  return {
    kind,
    key: `${kind}:${series.routineId}:${target.perWeek}:${target.field ?? ""}`,
    routineId: series.routineId,
    numbers: {
      target: target.perWeek,
      suggested,
      unit: measureUnitText(measure),
      weeks: weeks.join(", "),
    },
    change: {
      choiceName: `${verb} to ${suggested}`,
      line: `${series.name}: weekly target ${targetText(target.perWeek, measure)} to ${targetText(suggested, measure)}`,
      values: {
        routineId: series.routineId,
        version: series.version,
        target: targetValuesOf(target, suggested),
      },
    },
  };
};

interface TargetFit {
  readonly series: RoutineSeries;
  readonly target: WeeklyTarget;
  readonly measure: Measure;
  readonly today: string;
}

const eligibleWeeks = (
  { series, target, measure, today }: TargetFit,
  count: number
) => {
  const starts = fullWeekStartsBefore(today, count);
  return starts.every((start) => start >= target.effectiveFrom)
    ? Option.some(starts.map((start) => weekValueOf(series, measure, start)))
    : Option.none();
};

const meanOf = (values: readonly number[]) =>
  roundedAmount(values.reduce((sum, value) => sum + value, 0) / values.length);

const raiseSignal = (fit: TargetFit) =>
  Option.flatMap(
    Option.filter(eligibleWeeks(fit, weeksHitToRaise), (weeks) =>
      weeks.every((value) => value >= fit.target.perWeek)
    ),
    (weeks) =>
      Option.map(raisedTargetOf(fit.measure, fit.target.perWeek), (suggested) =>
        targetSignalOf({ kind: "target_raise", ...fit, weeks, suggested })
      )
  );

const lowerSignal = (fit: TargetFit) =>
  Option.flatMap(
    Option.filter(eligibleWeeks(fit, weeksUnderHalfToLower), (weeks) =>
      weeks.every((value) => value < fit.target.perWeek / 2)
    ),
    (weeks) =>
      Option.map(
        loweredTargetOf(fit.measure, fit.target.perWeek, meanOf(weeks)),
        (suggested) =>
          targetSignalOf({ kind: "target_lower", ...fit, weeks, suggested })
      )
  );

export const targetSignalsOf = (
  series: RoutineSeries,
  today: string
): readonly CoachingSignal[] => {
  const { target } = series;
  if (target === undefined) {
    return [];
  }
  const fit = {
    series,
    target,
    measure: targetMeasureOf(target, series),
    today,
  };
  return [
    ...Option.toArray(raiseSignal(fit)),
    ...Option.toArray(lowerSignal(fit)),
  ];
};

export const loweredTargetChangeOf = (
  series: RoutineSeries,
  achieved: number
): Option.Option<CoachingSignal> => {
  const { target } = series;
  if (target === undefined) {
    return Option.none();
  }
  const measure = targetMeasureOf(target, series);
  return Option.map(
    loweredTargetOf(measure, target.perWeek, achieved),
    (suggested) =>
      targetSignalOf({
        kind: "target_lower",
        series,
        target,
        measure,
        weeks: [achieved],
        suggested,
      })
  );
};
