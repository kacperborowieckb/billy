import { Option } from "effect";

import { roundedAmount } from "../routine/units.ts";
import type { Measure } from "./coaching-series.ts";

export const maxTargetRaiseShare = 0.1;

export const daysInWeekLimit = 7;

const smallAmountLimit = 10;

export const targetStepOf = (measure: Measure, target: number) => {
  if (measure._tag === "DoneDays") {
    return 1;
  }
  return target >= smallAmountLimit ? 1 : 0.5;
};

const downToStep = (value: number, step: number) =>
  roundedAmount(Math.floor(value / step + 1e-9) * step);

const nearestStep = (value: number, step: number) =>
  roundedAmount(Math.round(value / step) * step);

export const raisedTargetOf = (
  measure: Measure,
  target: number
): Option.Option<number> => {
  const step = targetStepOf(measure, target);
  const raised = downToStep(target * (1 + maxTargetRaiseShare), step);
  const limited =
    measure._tag === "DoneDays" ? Math.min(raised, daysInWeekLimit) : raised;
  return limited > target ? Option.some(limited) : Option.none();
};

export const isWithinRaiseCap = (before: number, after: number) =>
  after <= roundedAmount(before * (1 + maxTargetRaiseShare));

export const loweredTargetOf = (
  measure: Measure,
  target: number,
  achieved: number
): Option.Option<number> => {
  const step = targetStepOf(measure, target);
  const lowered = Math.max(
    step,
    Math.min(roundedAmount(target - step), nearestStep(achieved, step))
  );
  return lowered < target ? Option.some(lowered) : Option.none();
};
