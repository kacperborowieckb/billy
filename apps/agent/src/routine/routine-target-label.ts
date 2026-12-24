import { spokenChange, spokenNameOf } from "../receipt/spoken-change.ts";
import type { SpokenChange } from "../receipt/spoken-change.ts";
import {
  sameTarget,
  targetTitle,
  targetTitles,
} from "../receipt/target-label.ts";
import type { TargetLabel } from "../receipt/target-label.ts";
import type { RoutineTarget } from "./routine-target.ts";

const logLabelOf = (
  verb: SpokenChange["verb"],
  entries: readonly { readonly routineName: string }[]
) => {
  const names = [...new Set(entries.map(({ routineName }) => routineName))];
  return sameTarget(
    `log in ${targetTitles(names)}`,
    spokenChange(
      verb,
      `your entry for ${targetTitles(names)}`,
      names.map(spokenNameOf)
    )
  );
};

const spokenRoutineVerbs = {
  change: "change",
  pause: "pause",
  hold: "pause",
  resume: "resume",
} as const;

export const routineTargetLabelOf = (target: RoutineTarget): TargetLabel => {
  switch (target.op) {
    case "set_up": {
      return {
        ran: `Routine ${targetTitle(target.name)}`,
        notRun: "new Routine",
        spoken: {
          ran: spokenChange(
            "set up",
            `the routine ${targetTitle(target.name)}`,
            [spokenNameOf(target.name)]
          ),
        },
      };
    }
    case "log":
    case "confirm": {
      return logLabelOf("log", target.entries);
    }
    case "correct":
    case "delete_entry": {
      return logLabelOf(target.op === "correct" ? "change" : "delete", [
        target.entry,
      ]);
    }
    case "change":
    case "pause":
    case "hold":
    case "resume": {
      return sameTarget(
        `change to Routine ${targetTitle(target.routine.name)}`,
        spokenChange(
          spokenRoutineVerbs[target.op],
          `the routine ${targetTitle(target.routine.name)}`,
          [spokenNameOf(target.routine.name)]
        )
      );
    }
    case "coaching": {
      return target.level === undefined
        ? {}
        : sameTarget(
            `change to coaching, level ${target.level}`,
            spokenChange("change", `how I coach you to ${target.level}`, [
              target.level,
            ])
          );
    }
    default: {
      return target satisfies never;
    }
  }
};
