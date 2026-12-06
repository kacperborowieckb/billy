import { markUntrustedContent } from "../notes/note.ts";
import { checkInRhythmText } from "./check-in-rhythm.ts";
import { checkInConditionsText } from "./routine-change.ts";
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

const fieldsForModelOf = (
  { trustLevel }: Pick<StoredRoutine, "trustLevel">,
  fields: readonly string[]
) =>
  trustLevel === "untrusted"
    ? [markUntrustedContent(fields.join(", "))]
    : fields;

export const listedRoutineOf = (routine: StoredRoutine) => ({
  routineId: routine.routineId,
  name: routineLabelOf(routine),
  version: routine.version,
  state: routine.state,
  ...(routine.heldUntil === undefined ? {} : { heldUntil: routine.heldUntil }),
  checkInTime: routine.checkIn.time,
  checkIn: checkInRhythmText(routine.checkIn.rhythm, routine.checkIn.time),
  checkInConditions: checkInConditionsText(routine.checkIn),
  trackers: routine.trackers.map(({ trackerId, fields }) => ({
    trackerId,
    fields: fieldsForModelOf(routine, fields.map(fieldDescriptionOf)),
  })),
});

export const routineContextLineOf = (routine: StoredRoutine) =>
  [
    `- ${routine.routineId} v${routine.version}: ${routineLabelOf(routine)}`,
    `check-in ${checkInRhythmText(routine.checkIn.rhythm, routine.checkIn.time)}`,
    `fields ${fieldsForModelOf(
      routine,
      routine.trackers.flatMap(({ fields }) => fields.map(({ key }) => key))
    ).join(", ")}`,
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

export const valuesForModelOf = (
  entry: Pick<StoredEntry, "holdsOutsideText">,
  values: StoredEntry["shownValues"]
) =>
  entry.holdsOutsideText
    ? markUntrustedContent(JSON.stringify(values))
    : values;

export const entryOutputOf = (entry: StoredEntry) => ({
  entryId: entry.entryId,
  routineId: entry.routineId,
  routine: entry.routineName,
  period: entry.period,
  values: valuesForModelOf(entry, entry.shownValues),
  ...(Object.keys(entry.derivedValues).length === 0
    ? {}
    : { fromCode: entry.derivedValues }),
  recordState: entry.recordState,
  trustLevel: entry.trustLevel,
});
