import { runScriptToolName } from "../code-mode/script-api.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { checkInRhythmText } from "./check-in-rhythm.ts";
import { dayMeaningOf } from "./day-meaning.ts";
import { pinnedMetricText } from "./pinned-metric.ts";
import { pinnedMetricsOf } from "./pinned-metrics.ts";
import { checkInConditionsText, weeklyTargetText } from "./routine-change.ts";
import { fieldsOfRoutine } from "./routine-tracker.ts";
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

const pinnedMetricsForModelOf = (routine: StoredRoutine) => {
  const texts = pinnedMetricsOf(
    routine.pinnedMetrics,
    fieldsOfRoutine(routine)
  ).map(pinnedMetricText);
  return routine.pinnedMetrics === undefined
    ? texts
    : fieldsForModelOf(routine, texts);
};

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
  pinnedMetrics: pinnedMetricsForModelOf(routine),
  trackers: routine.trackers.map((tracker) => ({
    trackerId: tracker.trackerId,
    fields: fieldsForModelOf(routine, tracker.fields.map(fieldDescriptionOf)),
    ...(tracker.startedOn === undefined
      ? {}
      : { startedOn: tracker.startedOn }),
    dayMeaning: dayMeaningForModelOf(routine, tracker),
  })),
});

export type OutsideRoutineText = "marked" | "left_out";

const leavesOutTextOf = (
  { trustLevel }: Pick<StoredRoutine, "trustLevel">,
  outsideText: OutsideRoutineText
) => outsideText === "left_out" && trustLevel === "untrusted";

const trackerContextTextOf = (
  routine: StoredRoutine,
  tracker: StoredTracker,
  outsideText: OutsideRoutineText
) => {
  const leavesOutText = leavesOutTextOf(routine, outsideText);
  return [
    `; Tracker ${tracker.trackerId} v${tracker.version}`,
    ...(leavesOutText
      ? []
      : [
          `fields ${fieldsForModelOf(routine, tracker.fields.map(fieldWithUnitOf)).join(", ")}`,
        ]),
    `since ${tracker.startedOn ?? "no entry yet"}`,
    ...(leavesOutText
      ? []
      : [`day of an entry: ${dayMeaningForModelOf(routine, tracker)}`]),
  ].join(", ");
};

export const routineContextLineOf = (
  routine: StoredRoutine,
  outsideText: OutsideRoutineText
) =>
  [
    `- ${routine.routineId} v${routine.version}: ${leavesOutTextOf(routine, outsideText) ? "a Routine" : routineLabelOf(routine)}`,
    `check-in ${checkInRhythmText(routine.checkIn.rhythm, routine.checkIn.time)}`,
    ...stateTextOf(routine),
  ].join(", ") +
  routine.trackers
    .map((tracker) => trackerContextTextOf(routine, tracker, outsideText))
    .join("");

const leftOutTextLine = `A line with "a Routine" in place of a name leaves out the name and the fields, because they hold text from outside. When the work needs them, read them with ${runScriptToolName}: name the Tracker ids in its sources and call api.trackers().`;

export const routinesContextSection = (
  current: readonly StoredRoutine[],
  outsideText: OutsideRoutineText
) =>
  current.length === 0
    ? []
    : [
        [
          "The Routines of the Owner (id and version, name, check-in time, and each Tracker with its fields and units, the day of its first entry, and the day that an entry counts for). Code sends each check-in with buttons and logs the tap:",
          ...current.map((routine) =>
            routineContextLineOf(routine, outsideText)
          ),
          ...(current.some((routine) => leavesOutTextOf(routine, outsideText))
            ? [leftOutTextLine]
            : []),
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
