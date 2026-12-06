import type { RoutineProgress } from "@repo/contracts/routine-progress";

export const everyRoutineChoice = "All";

export interface RoutineChoice {
  readonly label: string;
  readonly routines: readonly RoutineProgress[];
}

const uniqueLabelOf = (name: string, taken: ReadonlySet<string>) => {
  let label = name;
  let copy = 1;
  while (taken.has(label)) {
    copy += 1;
    label = `${name} ${copy}`;
  }
  return label;
};

export const routineChoicesOf = (
  routines: readonly RoutineProgress[]
): readonly RoutineChoice[] => {
  const taken = new Set([everyRoutineChoice]);
  const single = routines.map((routine) => {
    const label = uniqueLabelOf(routine.name, taken);
    taken.add(label);
    return { label, routines: [routine] };
  });
  return [{ label: everyRoutineChoice, routines }, ...single];
};

export const chosenRoutinesOf = (
  choices: readonly RoutineChoice[],
  chosen: string
) =>
  (
    choices.find(({ label }) => label === chosen) ??
    choices.find(({ label }) => label === everyRoutineChoice)
  )?.routines ?? [];

const shownDay = (period: string) =>
  new Date(`${period}T00:00:00`).toLocaleDateString();

export const routineStateText = ({ state, heldUntil }: RoutineProgress) => {
  switch (state) {
    case "active": {
      return;
    }
    case "paused": {
      return "Paused";
    }
    case "held": {
      return heldUntil === undefined
        ? "On hold"
        : `On hold until ${shownDay(heldUntil)}`;
    }
    default: {
      return state satisfies never;
    }
  }
};
