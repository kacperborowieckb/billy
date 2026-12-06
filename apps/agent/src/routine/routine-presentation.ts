import { markUntrustedContent } from "../notes/note.ts";
import type { StoredRoutine } from "./routines.ts";

export const routineLabelOf = ({
  name,
  trustLevel,
}: Pick<StoredRoutine, "name" | "trustLevel">) =>
  trustLevel === "untrusted" ? markUntrustedContent(name) : name;

export const listedRoutineOf = (routine: StoredRoutine) => ({
  routineId: routine.routineId,
  name: routineLabelOf(routine),
  version: routine.version,
  checkInTime: routine.checkIn.time,
  trackers: routine.trackers.map(({ trackerId, fields }) => ({
    trackerId,
    fields: fields.map(({ key, type }) => `${key} (${type})`),
  })),
});

export const routineContextLineOf = (routine: StoredRoutine) =>
  `- ${routine.routineId}: ${routineLabelOf(routine)}, daily check-in ${routine.checkIn.time}, fields ${routine.trackers
    .flatMap(({ fields }) => fields.map(({ key }) => key))
    .join(", ")}`;

export const routinesContextSection = (active: readonly StoredRoutine[]) =>
  active.length === 0
    ? []
    : [
        [
          "The active Routines of the Owner (id, name, check-in time, fields). Code sends each check-in with buttons and logs the tap:",
          ...active.map(routineContextLineOf),
        ].join("\n"),
      ];
