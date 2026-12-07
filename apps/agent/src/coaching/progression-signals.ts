import { Option } from "effect";

import { fieldUnitOf } from "../routine/tracker-fields.ts";
import { roundedAmount } from "../routine/units.ts";
import type { RoutineSeries } from "./coaching-series.ts";
import type { CoachingSignal } from "./coaching-signal.ts";
import { maxTargetRaiseShare } from "./target-step.ts";
import { exercisesOf, isWorkoutSeries, sessionsOf } from "./workout-series.ts";
import type { Session } from "./workout-series.ts";

export const sessionsToProgress = 2;

interface ProgressionStep {
  readonly step: number;
  readonly grain: number;
}

const kilogramStep: ProgressionStep = { step: 2.5, grain: 0.5 };

const progressionSteps: Readonly<Record<string, ProgressionStep>> = {
  kg: kilogramStep,
  lb: { step: 5, grain: 1 },
};

export const progressionIncrementOf = (weight: number, unit: string) => {
  const { step, grain } = progressionSteps[unit] ?? kilogramStep;
  const capped =
    Math.floor((weight * maxTargetRaiseShare) / grain + 1e-9) * grain;
  return roundedAmount(Math.min(step, capped));
};

const topWeightOf = (session: Session) =>
  Math.max(...session.sets.map(({ weight }) => weight));

const repeatedTopWeight = (sessions: readonly Session[]) => {
  const recent = sessions.slice(-sessionsToProgress);
  if (recent.length < sessionsToProgress) {
    return Option.none();
  }
  const [first] = recent;
  const weight = first === undefined ? 0 : topWeightOf(first);
  if (
    weight <= 0 ||
    recent.some((session) => topWeightOf(session) !== weight)
  ) {
    return Option.none();
  }
  const goal = first?.sets.find((set) => set.weight === weight)?.reps ?? 0;
  const allRepsDone = recent.every((session) =>
    session.sets
      .filter((set) => set.weight === weight)
      .every(({ reps }) => reps >= goal)
  );
  return allRepsDone && goal > 0
    ? Option.some({ weight, reps: goal })
    : Option.none();
};

export const progressionSignalsOf = (
  series: RoutineSeries
): readonly CoachingSignal[] => {
  if (!isWorkoutSeries(series)) {
    return [];
  }
  const weightField = series.fields.find(({ key }) => key === "weight");
  const unit =
    weightField === undefined ? "kg" : (fieldUnitOf(weightField) ?? "kg");
  return exercisesOf(series).flatMap((exercise) =>
    Option.toArray(
      Option.flatMap(
        repeatedTopWeight(sessionsOf(series, exercise)),
        ({ weight, reps }) => {
          const increment = progressionIncrementOf(weight, unit);
          return increment <= 0
            ? Option.none()
            : Option.some<CoachingSignal>({
                kind: "progression",
                key: `progression:${series.routineId}:${exercise}:${weight}`,
                routineId: series.routineId,
                numbers: {
                  exercise,
                  weight,
                  reps,
                  sessions: sessionsToProgress,
                  suggested: roundedAmount(weight + increment),
                  unit,
                },
              });
        }
      )
    )
  );
};
