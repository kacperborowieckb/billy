import { addDays } from "../routine/routine-period.ts";
import { donePeriodsOf, firstPeriodOf } from "./coaching-series.ts";
import type { RoutineSeries } from "./coaching-series.ts";
import type { CoachingSignal } from "./coaching-signal.ts";

export const patternDays = 56;

export const minDaysInEachGroup = 10;

export const minEffectShare = 0.25;

const daysFrom = (from: string, to: string) => {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    days.push(day);
  }
  return days;
};

const shareDone = (done: ReadonlySet<string>, days: readonly string[]) =>
  days.filter((day) => done.has(day)).length / days.length;

const patternOf = (
  routine: RoutineSeries,
  other: RoutineSeries,
  today: string
): readonly CoachingSignal[] => {
  const firstOfBoth = [firstPeriodOf(routine), firstPeriodOf(other)];
  if (firstOfBoth.includes(undefined)) {
    return [];
  }
  const from = [addDays(today, -patternDays), ...(firstOfBoth as string[])]
    .toSorted()
    .at(-1) as string;
  const days = daysFrom(from, addDays(today, -1));
  const otherDone = donePeriodsOf(other);
  const withOther = days.filter((day) => otherDone.has(day));
  const withoutOther = days.filter((day) => !otherDone.has(day));
  if (
    withOther.length < minDaysInEachGroup ||
    withoutOther.length < minDaysInEachGroup
  ) {
    return [];
  }
  const done = donePeriodsOf(routine);
  const withShare = shareDone(done, withOther);
  const withoutShare = shareDone(done, withoutOther);
  if (Math.abs(withShare - withoutShare) < minEffectShare) {
    return [];
  }
  return [
    {
      kind: "pattern",
      key: `pattern:${routine.routineId}:${other.routineId}`,
      routineId: routine.routineId,
      otherRoutineId: other.routineId,
      numbers: {
        other: other.name,
        donePercentOnOtherDays: Math.round(withShare * 100),
        donePercentOnDaysWithoutOther: Math.round(withoutShare * 100),
        daysWithOther: withOther.length,
        daysWithoutOther: withoutOther.length,
      },
    },
  ];
};

export const patternSignalsOf = (
  all: readonly RoutineSeries[],
  today: string
): readonly CoachingSignal[] =>
  all.flatMap((routine) =>
    all
      .filter((other) => other.routineId !== routine.routineId)
      .flatMap((other) => patternOf(routine, other, today))
  );
