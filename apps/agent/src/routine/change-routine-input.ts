import { DateTime, Effect, Option, Result, Schema } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { setTimeZoneCall } from "../settings/settings-names.ts";
import {
  ChangeValues,
  ConfirmValues,
  CorrectValues,
  EntryValues,
  HoldValues,
  LogValues,
  SetUpValues,
  VersionedValues,
} from "./change-routine-values.ts";
import type { ChangeRoutineCall } from "./change-routine-values.ts";
import { rhythmOfInput } from "./check-in-rhythm.ts";
import { coachingChangeOf } from "./coaching-call.ts";
import { changedPinnedMetricsOf } from "./pinned-metrics.ts";
import {
  changedCheckInOf,
  changedFieldsOf,
  changesAnything,
  fieldsWithNew,
} from "./routine-change.ts";
import { defaultCheckInConditions } from "./routine-manifest.ts";
import { localPeriodOf, loggedPeriodOf } from "./routine-period.ts";
import { routineLabelOf } from "./routine-presentation.ts";
import type { NamedEntryToLog, RoutineTarget } from "./routine-target.ts";
import { routinesToolName, routinesWith } from "./routine-tool-names.ts";
import type { RoutineChangeOp } from "./routine-tool-names.ts";
import type { RoutineToolServices } from "./routine-tool-services.ts";
import { fieldsOfRoutine } from "./routine-tracker.ts";
import type { EntryToLog } from "./tracker-entries.ts";
import { yesOrNoHabitFields } from "./tracker-fields.ts";
import type { TrackerField } from "./tracker-fields.ts";
import { workoutSetFieldsOf } from "./workout-set.ts";

const presetFieldsOf = ({
  preset = "yes_or_no",
  unit = "kg",
}: typeof SetUpValues.Type): readonly TrackerField[] =>
  preset === "workout_set"
    ? [...yesOrNoHabitFields, ...workoutSetFieldsOf(unit)]
    : yesOrNoHabitFields;

export const routineNotChangedMessage =
  "The Routine was not changed. Tell the Owner that it did not work.";

export const noTimeZoneForRoutineMessage = `The time zone of the Owner is not known, so the Routine did not change. Ask the Owner where they live or for their time zone, call ${setTimeZoneCall}, and then try again.`;

export const staleRoutineReasonForOwner =
  "The Routine changed after this was offered";

export const routineGoneReasonForOwner = "The Routine is gone";

export const entryGoneReasonForOwner = "The logged entry is gone";

const valuesMessageOf = (op: RoutineChangeOp, problems: readonly string[]) =>
  `The values do not fit ${op}, so nothing changed: ${problems.join("; ")}. Check the values against the description of ${routinesToolName} and the fields from ${routinesWith("list")}, and call again. When the Owner's words do not say a required value, ask the Owner one question with ${routinesToolName} calls as Choices, and write nothing before the answer. When no Routine fits, offer to set one up with a ${routinesWith("set_up")} call as a Choice.`;

export const failWith = (op: RoutineChangeOp, problems: readonly string[]) =>
  new ToolFailed({ message: valuesMessageOf(op, problems) });

const decoded = <A>(
  op: RoutineChangeOp,
  schema: Schema.Codec<A, unknown>,
  values: unknown
) =>
  Schema.decodeUnknownEffect(schema)(values).pipe(
    Effect.mapError((issue) => failWith(op, [String(issue)]))
  );

const timeZoneOf = Effect.fnUntraced(function* timeZoneOf({
  ownerTimeZone,
}: RoutineToolServices) {
  const timeZone = yield* ownerTimeZone;
  if (Option.isNone(timeZone)) {
    return yield* new ToolFailed({ message: noTimeZoneForRoutineMessage });
  }
  return timeZone.value;
});

const currentRoutine = Effect.fnUntraced(function* currentRoutine(
  { routines }: RoutineToolServices,
  { routineId, version }: typeof VersionedValues.Type
) {
  const routine = yield* routines.byId(routineId).pipe(Effect.orDie);
  if (Option.isNone(routine)) {
    return yield* new ToolFailed({
      message: `No Routine has the id ${routineId}. Call ${routinesWith("list")}.`,
      reasonForOwner: routineGoneReasonForOwner,
    });
  }
  if (routine.value.version !== version) {
    return yield* new ToolFailed({
      message: `The Routine is now at version ${routine.value.version}, so this call for version ${version} changed nothing. Read it again with ${routinesWith("list")} before you change it.`,
      reasonForOwner: staleRoutineReasonForOwner,
    });
  }
  return routine.value;
});

const storedEntry = Effect.fnUntraced(function* storedEntry(
  { routines }: RoutineToolServices,
  entryId: string
) {
  const entry = yield* routines.entryById(entryId).pipe(Effect.orDie);
  if (Option.isNone(entry)) {
    return yield* new ToolFailed({
      message: `No logged entry has the id ${entryId}. Call ${routinesWith("entries")}.`,
      reasonForOwner: entryGoneReasonForOwner,
    });
  }
  return entry.value;
});

const resolveSetUp = Effect.fnUntraced(function* resolveSetUp(
  services: RoutineToolServices,
  values: unknown
) {
  const setUp = yield* decoded("set_up", SetUpValues, values);
  const fields = fieldsWithNew(
    presetFieldsOf(setUp),
    setUp.fields ?? [],
    false
  );
  if (Result.isFailure(fields)) {
    return yield* failWith("set_up", fields.failure);
  }
  const timeZone = yield* timeZoneOf(services);
  return {
    op: "set_up",
    name: setUp.name,
    writtenFields: setUp.fields ?? [],
    checkIn: {
      time: setUp.checkInTime,
      rhythm: rhythmOfInput(
        setUp.rhythm ?? "daily",
        localPeriodOf(yield* DateTime.now, timeZone)
      ),
      onlyIfNotLogged:
        setUp.onlyIfNotLogged ?? defaultCheckInConditions.onlyIfNotLogged,
      nudge: setUp.nudge ?? defaultCheckInConditions.nudge,
    },
    fields: fields.success,
    ...(setUp.dayMeaning === undefined ? {} : { dayMeaning: setUp.dayMeaning }),
    timeZone,
  } satisfies RoutineTarget;
});

const namedEntry = Effect.fnUntraced(function* namedEntry(
  { routines }: RoutineToolServices,
  entry: EntryToLog
) {
  const routine = yield* routines.byId(entry.routineId).pipe(Effect.orDie);
  if (Option.isNone(routine)) {
    return yield* failWith("log", [`${entry.routineId} is not a Routine id`]);
  }
  return {
    ...entry,
    routineName: routineLabelOf(routine.value),
  } satisfies NamedEntryToLog;
});

const draftEntries = Effect.fnUntraced(function* draftEntries(
  { routines }: RoutineToolServices,
  entryIds: readonly string[]
) {
  const found = yield* Effect.forEach(entryIds, (entryId) =>
    routines.entryById(entryId).pipe(Effect.orDie)
  );
  const drafts = found.flatMap((entry) =>
    Option.isSome(entry) && entry.value.recordState === "draft"
      ? [entry.value]
      : []
  );
  if (drafts.length === 0) {
    return yield* new ToolFailed({
      message: `None of these entries is a draft any more, so nothing changed. Call ${routinesWith("entries")} and drafts true.`,
      reasonForOwner: "These entries are already logged or gone",
    });
  }
  return drafts;
});

const resolveLog = Effect.fnUntraced(function* resolveLog(
  services: RoutineToolServices,
  values: unknown
) {
  const { entries } = yield* decoded("log", LogValues, values);
  const today = loggedPeriodOf(
    yield* DateTime.now,
    yield* timeZoneOf(services)
  );
  const future = entries.flatMap(({ period }) =>
    period !== undefined && period > today
      ? [
          `${period} is after today, ${today}; before 04:00 local time today is still the day before, so leave out period for now`,
        ]
      : []
  );
  if (future.length > 0) {
    return yield* failWith("log", future);
  }
  const named = yield* Effect.forEach(entries, (entry) =>
    namedEntry(services, {
      routineId: entry.routineId,
      values: entry.values,
      period: entry.period ?? today,
    })
  );
  return { op: "log", entries: named } satisfies RoutineTarget;
});

const resolveChange = Effect.fnUntraced(function* resolveChange(
  services: RoutineToolServices,
  values: unknown
) {
  const { routineId, version, ...change } = yield* decoded(
    "change",
    ChangeValues,
    values
  );
  if (!changesAnything(change)) {
    return yield* failWith("change", ["it names no change"]);
  }
  const routine = yield* currentRoutine(services, { routineId, version });
  const fields = changedFieldsOf(fieldsOfRoutine(routine), change);
  if (Result.isFailure(fields)) {
    return yield* failWith("change", fields.failure);
  }
  const pinnedMetrics = changedPinnedMetricsOf(
    routine.pinnedMetrics,
    fields.success,
    change
  );
  if (Result.isFailure(pinnedMetrics)) {
    return yield* failWith("change", pinnedMetrics.failure);
  }
  const timeZone = yield* timeZoneOf(services);
  return {
    op: "change",
    routine,
    change,
    checkIn: changedCheckInOf(
      routine.checkIn,
      change,
      localPeriodOf(yield* DateTime.now, timeZone)
    ),
    fields: fields.success,
    pinnedMetrics: pinnedMetrics.success,
    timeZone,
  } satisfies RoutineTarget;
});

const resolveHold = Effect.fnUntraced(function* resolveHold(
  services: RoutineToolServices,
  values: unknown
) {
  const { until, ...versioned } = yield* decoded("hold", HoldValues, values);
  const today = loggedPeriodOf(
    yield* DateTime.now,
    yield* timeZoneOf(services)
  );
  if (until < today) {
    return yield* failWith("hold", [`${until} is before today, ${today}`]);
  }
  return {
    op: "hold",
    routine: yield* currentRoutine(services, versioned),
    until,
  } satisfies RoutineTarget;
});

const resolveCoaching = (services: RoutineToolServices, values: unknown) =>
  coachingChangeOf(services.coaching.signals, values, (problems) =>
    failWith("coaching", problems)
  ).pipe(
    Effect.map((change): RoutineTarget => ({ op: "coaching", ...change }))
  );

export const resolveRoutineCall =
  (services: RoutineToolServices) =>
  ({
    op,
    ...values
  }: ChangeRoutineCall): Effect.Effect<RoutineTarget, ToolFailed> => {
    switch (op) {
      case "set_up": {
        return resolveSetUp(services, values);
      }
      case "log": {
        return resolveLog(services, values);
      }
      case "correct": {
        return decoded(op, CorrectValues, values).pipe(
          Effect.flatMap(({ entryId, values: corrected }) =>
            storedEntry(services, entryId).pipe(
              Effect.map((entry): RoutineTarget => ({
                op,
                entry,
                values: corrected,
              }))
            )
          )
        );
      }
      case "delete_entry": {
        return decoded(op, EntryValues, values).pipe(
          Effect.flatMap(({ entryId }) => storedEntry(services, entryId)),
          Effect.map((entry): RoutineTarget => ({ op, entry }))
        );
      }
      case "confirm": {
        return decoded(op, ConfirmValues, values).pipe(
          Effect.flatMap(({ entryIds }) => draftEntries(services, entryIds)),
          Effect.map((entries): RoutineTarget => ({ op, entries }))
        );
      }
      case "change": {
        return resolveChange(services, values);
      }
      case "pause":
      case "resume": {
        return decoded(op, VersionedValues, values).pipe(
          Effect.flatMap((versioned) => currentRoutine(services, versioned)),
          Effect.map((routine): RoutineTarget => ({ op, routine }))
        );
      }
      case "hold": {
        return resolveHold(services, values);
      }
      case "coaching": {
        return resolveCoaching(services, values);
      }
      default: {
        return op satisfies never;
      }
    }
  };
