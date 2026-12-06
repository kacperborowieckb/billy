import { markUntrustedContent } from "../notes/note.ts";
import type { StoredRoutine } from "./routines.ts";
import type { StoredEntry } from "./tracker-entries.ts";
import { fieldDescriptionOf } from "./tracker-fields.ts";

export const routineLabelOf = ({
  name,
  trustLevel,
}: Pick<StoredRoutine, "name" | "trustLevel">) =>
  trustLevel === "untrusted" ? markUntrustedContent(name) : name;

const stateTextOf = ({ state, heldUntil }: StoredRoutine) => {
  if (state === "paused") {
    return ["paused"];
  }
  return state === "held" ? [`held until ${heldUntil ?? ""}`] : [];
};

export const listedRoutineOf = (routine: StoredRoutine) => ({
  routineId: routine.routineId,
  name: routineLabelOf(routine),
  version: routine.version,
  state: routine.state,
  ...(routine.heldUntil === undefined ? {} : { heldUntil: routine.heldUntil }),
  checkInTime: routine.checkIn.time,
  trackers: routine.trackers.map(({ trackerId, fields }) => ({
    trackerId,
    fields:
      routine.trustLevel === "untrusted"
        ? [markUntrustedContent(fields.map(fieldDescriptionOf).join(", "))]
        : fields.map(fieldDescriptionOf),
  })),
});

export const routineContextLineOf = (routine: StoredRoutine) =>
  [
    `- ${routine.routineId} v${routine.version}: ${routineLabelOf(routine)}`,
    `daily check-in ${routine.checkIn.time}`,
    `fields ${routine.trackers
      .flatMap(({ fields }) => fields.map(({ key }) => key))
      .join(", ")}`,
    ...stateTextOf(routine),
  ].join(", ");

export const routinesContextSection = (current: readonly StoredRoutine[]) =>
  current.length === 0
    ? []
    : [
        [
          "The Routines of the Owner (id and version, name, check-in time, fields). Code sends each check-in with buttons and logs the tap:",
          ...current.map(routineContextLineOf),
        ].join("\n"),
      ];

export const entryOutputOf = (entry: StoredEntry) => ({
  entryId: entry.entryId,
  routineId: entry.routineId,
  routine: entry.routineName,
  period: entry.period,
  values:
    entry.trustLevel === "untrusted"
      ? markUntrustedContent(JSON.stringify(entry.shownValues))
      : entry.shownValues,
  recordState: entry.recordState,
  trustLevel: entry.trustLevel,
});
