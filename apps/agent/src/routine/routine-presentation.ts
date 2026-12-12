import { markUntrustedContent } from "../notes/note.ts";
import { checkInRhythmText } from "./check-in-rhythm.ts";
import { dayMeaningOf } from "./day-meaning.ts";
import { checkInConditionsText, weeklyTargetText } from "./routine-change.ts";
import type { StoredRoutine, StoredTracker } from "./routines.ts";
import type { StoredEntry } from "./tracker-entries.ts";
import { fieldDescriptionOf, fieldUnitOf } from "./tracker-fields.ts";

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

const fieldWithUnitOf = (field: StoredTracker["fields"][number]) => {
  const unit = fieldUnitOf(field);
  return unit === undefined ? field.key : `${field.key} (${unit})`;
};

const dayMeaningForModelOf = (
  routine: Pick<StoredRoutine, "trustLevel">,
  tracker: StoredTracker
) =>
  routine.trustLevel === "untrusted"
    ? markUntrustedContent(dayMeaningOf(tracker))
    : dayMeaningOf(tracker);

const weeklyTargetForModelOf = ({
  target,
  trustLevel,
}: Pick<StoredRoutine, "target" | "trustLevel">) =>
  trustLevel === "untrusted" && target?.field !== undefined
    ? markUntrustedContent(weeklyTargetText(target))
    : weeklyTargetText(target);

export const listedRoutineOf = (routine: StoredRoutine) => ({
  routineId: routine.routineId,
  name: routineLabelOf(routine),
  version: routine.version,
  state: routine.state,
  ...(routine.heldUntil === undefined ? {} : { heldUntil: routine.heldUntil }),
  checkInTime: routine.checkIn.time,
  checkIn: checkInRhythmText(routine.checkIn.rhythm, routine.checkIn.time),
  checkInConditions: checkInConditionsText(routine.checkIn),
  weeklyTarget: weeklyTargetForModelOf(routine),
  trackers: routine.trackers.map((tracker) => ({
    trackerId: tracker.trackerId,
    fields: fieldsForModelOf(routine, tracker.fields.map(fieldDescriptionOf)),
    ...(tracker.startedOn === undefined
      ? {}
      : { startedOn: tracker.startedOn }),
    dayMeaning: dayMeaningForModelOf(routine, tracker),
  })),
});

const trackerContextTextOf = (routine: StoredRoutine, tracker: StoredTracker) =>
  [
    `; Tracker ${tracker.trackerId} v${tracker.version}`,
    `fields ${fieldsForModelOf(routine, tracker.fields.map(fieldWithUnitOf)).join(", ")}`,
    `since ${tracker.startedOn ?? "no entry yet"}`,
    `day of an entry: ${dayMeaningForModelOf(routine, tracker)}`,
  ].join(", ");

export const routineContextLineOf = (routine: StoredRoutine) =>
  [
    `- ${routine.routineId} v${routine.version}: ${routineLabelOf(routine)}`,
    `check-in ${checkInRhythmText(routine.checkIn.rhythm, routine.checkIn.time)}`,
    ...stateTextOf(routine),
  ].join(", ") +
  routine.trackers
    .map((tracker) => trackerContextTextOf(routine, tracker))
    .join("");

export const routinesContextSection = (current: readonly StoredRoutine[]) =>
  current.length === 0
    ? []
    : [
        [
          "The Routines of the Owner (id and version, name, check-in time, and each Tracker with its fields and units, the day of its first entry, and the day that an entry counts for). Code sends each check-in with buttons and logs the tap:",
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
