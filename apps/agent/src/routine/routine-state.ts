import type { RoutineState } from "./routine-values.ts";

export interface RoutineStateOn {
  readonly state: RoutineState;
  readonly heldUntil: string | undefined;
}

export const isPausedOn = (
  { state, heldUntil }: RoutineStateOn,
  period: string
) =>
  state === "paused" ||
  (state === "held" && heldUntil !== undefined && period <= heldUntil);
