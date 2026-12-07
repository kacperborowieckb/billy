import { Option } from "effect";

import { addDays } from "../routine/routine-period.ts";
import { fieldUnitOf } from "../routine/tracker-fields.ts";
import { donePeriodsOf, isDone, numberOf } from "./coaching-series.ts";
import type { RoutineSeries, SeriesEntry } from "./coaching-series.ts";
import type { CoachingSignal } from "./coaching-signal.ts";
import { exerciseOf, isWorkoutSeries } from "./workout-series.ts";

export const streakMilestones = [7, 14, 21, 30, 50, 100, 150, 200, 365];

export const countMilestones = [10, 25, 50, 100, 200, 300, 500, 1000];

export const minEarlierValuesForBest = 3;

const streakEndingAt = (done: ReadonlySet<string>, period: string) => {
  let streak = 0;
  let day = period;
  while (done.has(day)) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
};

const streakSignal = (
  series: RoutineSeries,
  entry: SeriesEntry
): readonly CoachingSignal[] => {
  const streak = streakEndingAt(donePeriodsOf(series), entry.period);
  return streakMilestones.includes(streak)
    ? [
        {
          kind: "streak_milestone",
          key: `streak_milestone:${series.routineId}:${streak}:${entry.period}`,
          routineId: series.routineId,
          numbers: { streak },
        },
      ]
    : [];
};

const countSignal = (series: RoutineSeries): readonly CoachingSignal[] => {
  const done = donePeriodsOf(series).size;
  return countMilestones.includes(done)
    ? [
        {
          kind: "count_milestone",
          key: `count_milestone:${series.routineId}:${done}`,
          routineId: series.routineId,
          numbers: { doneDays: done },
        },
      ]
    : [];
};

interface BestCandidate {
  readonly key: string;
  readonly unit: string | undefined;
  readonly sameGroup: (other: SeriesEntry) => boolean;
  readonly exercise: string | undefined;
}

const bestCandidatesOf = (
  series: RoutineSeries,
  entry: SeriesEntry
): readonly BestCandidate[] => {
  if (isWorkoutSeries(series)) {
    const exercise = exerciseOf(entry);
    const weight = series.fields.find(({ key }) => key === "weight");
    return exercise === undefined || weight === undefined
      ? []
      : [
          {
            key: "weight",
            unit: fieldUnitOf(weight),
            exercise,
            sameGroup: (other) => exerciseOf(other) === exercise,
          },
        ];
  }
  return series.fields
    .filter(
      ({ type }) => type === "number" || type === "duration" || type === "count"
    )
    .map((field) => ({
      key: field.key,
      unit: fieldUnitOf(field),
      exercise: undefined,
      sameGroup: () => true,
    }));
};

const bestSignalOf = (
  series: RoutineSeries,
  entry: SeriesEntry,
  candidate: BestCandidate
): Option.Option<CoachingSignal> => {
  const value = numberOf(series, entry, candidate.key);
  const earlier = series.entries
    .filter((other) => other !== entry && candidate.sameGroup(other))
    .flatMap((other) => Option.toArray(numberOf(series, other, candidate.key)));
  if (Option.isNone(value) || earlier.length < minEarlierValuesForBest) {
    return Option.none();
  }
  const previous = Math.max(...earlier);
  return value.value > previous
    ? Option.some({
        kind: "best",
        key: `best:${series.routineId}:${candidate.key}:${candidate.exercise ?? ""}:${value.value}`,
        routineId: series.routineId,
        numbers: {
          field: candidate.key,
          value: value.value,
          previous,
          ...(candidate.unit === undefined ? {} : { unit: candidate.unit }),
          ...(candidate.exercise === undefined
            ? {}
            : { exercise: candidate.exercise }),
        },
      })
    : Option.none();
};

export const newsOfEntry = (
  series: RoutineSeries,
  entry: SeriesEntry
): readonly CoachingSignal[] => [
  ...bestCandidatesOf(series, entry).flatMap((candidate) =>
    Option.toArray(bestSignalOf(series, entry, candidate))
  ),
  ...(isDone(entry)
    ? [...streakSignal(series, entry), ...countSignal(series)]
    : []),
];
