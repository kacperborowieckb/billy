import {
  sameTarget,
  targetTitle,
  targetTitles,
} from "../receipt/target-label.ts";
import type { TargetLabel } from "../receipt/target-label.ts";
import type { RoutineTarget } from "./routine-target.ts";

const logLabelOf = (entries: readonly { readonly routineName: string }[]) =>
  sameTarget(
    `log in ${targetTitles([...new Set(entries.map(({ routineName }) => routineName))])}`
  );

export const routineTargetLabelOf = (target: RoutineTarget): TargetLabel => {
  switch (target.op) {
    case "set_up": {
      return {
        ran: `Routine ${targetTitle(target.name)}`,
        notRun: "new Routine",
      };
    }
    case "log":
    case "confirm": {
      return logLabelOf(target.entries);
    }
    case "correct":
    case "delete_entry": {
      return logLabelOf([target.entry]);
    }
    case "change":
    case "pause":
    case "hold":
    case "resume": {
      return sameTarget(
        `change to Routine ${targetTitle(target.routine.name)}`
      );
    }
    case "coaching": {
      return target.level === undefined
        ? {}
        : sameTarget(`change to coaching, level ${target.level}`);
    }
    default: {
      return target satisfies never;
    }
  }
};
