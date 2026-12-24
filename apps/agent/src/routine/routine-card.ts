import { Option } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import type { AnswerLabels, CodeCard } from "../approval/approval-summary.ts";
import { unmarkUntrustedContent } from "../notes/note.ts";
import { checkInRhythmText } from "./check-in-rhythm.ts";
import { defaultDayMeaning } from "./day-meaning.ts";
import { pinnedMetricsOf } from "./pinned-metrics.ts";
import type { RoutineChange } from "./routine-change.ts";
import {
  changedValue,
  changeLinesOf,
  checkInConditionsText,
} from "./routine-change.ts";
import type { NewCheckIn } from "./routine-manifest.ts";
import { periodText } from "./routine-period.ts";
import type { RoutineTarget } from "./routine-target.ts";
import { fieldsOfRoutine } from "./routine-tracker.ts";
import type { StoredRoutine } from "./routines.ts";
import type { StoredEntry } from "./tracker-entries.ts";
import { fieldDescriptionOf } from "./tracker-fields.ts";
import type { TrackerField } from "./tracker-fields.ts";

const shownValueText = (value: unknown) => {
  if (value === true) {
    return "yes";
  }
  if (value === false) {
    return "no";
  }
  return typeof value === "object" ? JSON.stringify(value) : String(value);
};

export const valuesText = (values: Readonly<Record<string, unknown>>) =>
  Object.entries(values)
    .map(([key, value]) => `${key} ${shownValueText(value)}`)
    .join(", ");

export const entryLineOf = (
  entry: Pick<StoredEntry, "routineName" | "period">
) => `${entry.routineName}, ${periodText(entry.period)}`;

export const checkInText = ({ rhythm, time }: NewCheckIn) =>
  checkInRhythmText(rhythm, time);

const dayMeaningLineOf = ({ dayMeaning }: RoutineChange) =>
  dayMeaning === undefined
    ? []
    : [`Day of an entry: ${quoted(dayMeaning ?? defaultDayMeaning)}`];

const changeLinesOfTarget = ({
  routine,
  change,
  checkIn,
  fields,
  pinnedMetrics,
}: Extract<RoutineTarget, { readonly op: "change" }>) => [
  ...changeLinesOf(
    {
      name: routine.name,
      checkIn: routine.checkIn,
      fields: fieldsOfRoutine(routine),
      target: routine.target,
      coachingLevel: routine.coachingLevel,
      pinnedMetrics: pinnedMetricsOf(
        routine.pinnedMetrics,
        fieldsOfRoutine(routine)
      ),
    },
    {
      name: change.name ?? routine.name,
      checkIn,
      fields,
      target: changedValue(routine.target, change.target),
      coachingLevel: changedValue(routine.coachingLevel, change.coachingLevel),
      pinnedMetrics: pinnedMetricsOf(pinnedMetrics, fields),
    }
  ),
  ...dayMeaningLineOf(change),
];

const conditionsLineOf = (checkIn: NewCheckIn) => {
  const conditions = checkInConditionsText(checkIn);
  return conditions === "" ? [] : [`Conditions: ${conditions}`];
};

export const routineCallSummary = (target: RoutineTarget): string => {
  switch (target.op) {
    case "set_up": {
      return `Set up the Routine ${quoted(target.name)} with a check-in ${checkInText(target.checkIn)}`;
    }
    case "log": {
      return `Log ${target.entries
        .map((entry) => `${entryLineOf(entry)}: ${valuesText(entry.values)}`)
        .join("; ")}`;
    }
    case "correct": {
      return `Correct ${entryLineOf(target.entry)}: ${valuesText(target.values)}`;
    }
    case "delete_entry": {
      return `Delete the entry ${entryLineOf(target.entry)}: ${valuesText(target.entry.shownValues)}`;
    }
    case "confirm": {
      return `Log ${target.entries
        .map(
          (entry) => `${entryLineOf(entry)}: ${valuesText(entry.shownValues)}`
        )
        .join("; ")}`;
    }
    case "change": {
      return `Change the Routine ${quoted(target.routine.name)}: ${changeLinesOfTarget(target).join("; ")}`;
    }
    case "pause": {
      return `Pause the Routine ${quoted(target.routine.name)}`;
    }
    case "hold": {
      return `Hold the Routine ${quoted(target.routine.name)} until ${periodText(target.until)}`;
    }
    case "resume": {
      return `Resume the Routine ${quoted(target.routine.name)}`;
    }
    case "coaching": {
      return coachingLineOf(target);
    }
    default: {
      return target satisfies never;
    }
  }
};

export const ownerCallLineOf = (target: RoutineTarget) =>
  unmarkUntrustedContent(routineCallSummary(target));

export const coachingLineOf = ({
  level,
  mute,
  unmute,
}: Extract<RoutineTarget, { readonly op: "coaching" }>) =>
  [
    ...(level === undefined ? [] : [`Coaching level: ${level}`]),
    ...(mute.length === 0 ? [] : [`Mute coaching: ${mute.join(", ")}`]),
    ...(unmute.length === 0 ? [] : [`Unmute coaching: ${unmute.join(", ")}`]),
  ].join("; ");

const cardHeading = "Routine card. Nothing changes before your tap.";

const reachLine =
  "Reaches: only your Routine records. No Connection, sends only to you.";

const verbsLine =
  "Can: write the entries of your Routines and send their check-ins to you.";

const costLine =
  "Cost: check-ins make no model call and count toward your daily message Budget.";

const versionLine = (routine: StoredRoutine, next: string) =>
  `Routine ${quoted(routine.name)}, version ${routine.version}${next}`;

const resourceLinesOf = (
  fields: readonly TrackerField[],
  checkIn: NewCheckIn
) => [
  `Tracker: ${fields.map(fieldDescriptionOf).join(", ")}`,
  `Check-in: ${checkInText(checkIn)}, a message to you with buttons`,
  ...conditionsLineOf(checkIn),
];

const currentResourceLinesOf = (routine: StoredRoutine) =>
  resourceLinesOf(fieldsOfRoutine(routine), routine.checkIn);

const cardBodyOf = (
  target: RoutineTarget
): Option.Option<readonly string[]> => {
  switch (target.op) {
    case "set_up": {
      return Option.some([
        `New Routine ${quoted(target.name)}, version 1`,
        ...resourceLinesOf(target.fields, target.checkIn),
        ...(target.dayMeaning === undefined
          ? []
          : [`Day of an entry: ${quoted(target.dayMeaning)}`]),
      ]);
    }
    case "change": {
      return Option.some([
        versionLine(target.routine, ` to ${target.routine.version + 1}`),
        ...changeLinesOfTarget(target),
        ...resourceLinesOf(target.fields, target.checkIn),
      ]);
    }
    case "pause": {
      return Option.some([
        versionLine(target.routine, ": pause"),
        "No check-ins until you resume it.",
        ...currentResourceLinesOf(target.routine),
      ]);
    }
    case "hold": {
      return Option.some([
        versionLine(target.routine, `: hold until ${periodText(target.until)}`),
        "No check-ins until then.",
        ...currentResourceLinesOf(target.routine),
      ]);
    }
    case "resume": {
      return Option.some([
        versionLine(target.routine, ": resume"),
        `Check-ins start again, ${checkInText(target.routine.checkIn)}.`,
        ...currentResourceLinesOf(target.routine),
      ]);
    }
    case "coaching": {
      return Option.some([
        `Coaching for all your Routines: ${coachingLineOf(target)}`,
      ]);
    }
    default: {
      return Option.none();
    }
  }
};

export const routineCardOf = (target: RoutineTarget) =>
  Option.map(cardBodyOf(target), (body) =>
    [cardHeading, ...body, verbsLine, reachLine, costLine].join("\n")
  );

const answerLabelsOf = (verb: string): AnswerLabels => ({
  approve: verb,
  reject: "No",
});

const cardQuestionOf = (
  target: RoutineTarget
): Option.Option<{ readonly verb: string; readonly line: string }> => {
  switch (target.op) {
    case "set_up": {
      return Option.some({
        verb: "Start",
        line: `Start ${quoted(target.name)}: check-in ${checkInText(target.checkIn)}?`,
      });
    }
    case "change": {
      return Option.some({
        verb: "Change",
        line: `Change ${quoted(target.routine.name)}: ${changeLinesOfTarget(target).join("; ")}?`,
      });
    }
    case "pause":
    case "resume": {
      const verb = target.op === "pause" ? "Pause" : "Resume";
      return Option.some({
        verb,
        line: `${verb} ${quoted(target.routine.name)}?`,
      });
    }
    case "coaching": {
      return Option.some({
        verb: "Set",
        line: `Set coaching: ${coachingLineOf(target)}?`,
      });
    }
    case "hold": {
      return Option.some({
        verb: "Hold",
        line: `Hold ${quoted(target.routine.name)} until ${periodText(target.until)}?`,
      });
    }
    default: {
      return Option.none();
    }
  }
};

export const routineCodeCardOf = (
  target: RoutineTarget
): Option.Option<CodeCard> =>
  Option.zipWith(
    cardQuestionOf(target),
    routineCardOf(target),
    ({ verb, line }, details) => ({
      line,
      details,
      answerLabels: answerLabelsOf(verb),
    })
  );
