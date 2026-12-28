import { DateTime, Effect, Option, Schema } from "effect";
import type { SqlError } from "effect/sql/SqlError";

import type { Journal } from "../journal/journal.ts";
import {
  promptOrigins,
  scheduleActions,
} from "../personal-agent/storage-values.ts";
import { nextOccurrence } from "../time/next-occurrence.ts";
import { actionColumnOfTag } from "./schedule-action.ts";
import type { makeScheduleQueries, ScheduleRow } from "./schedule-queries.ts";
import { toSchedule } from "./schedule.ts";

export const ScheduleFieldsSchema = Schema.Struct({
  action: Schema.Literals(scheduleActions),
  text: Schema.String,
  promptOrigin: Schema.Literals(promptOrigins),
  nextDueAt: Schema.String,
  recurrence: Schema.NullOr(Schema.String),
  recurrenceTimeZone: Schema.NullOr(Schema.String),
  localTimeZone: Schema.NullOr(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null))
  ),
});

export type ScheduleFields = typeof ScheduleFieldsSchema.Type;

export interface StoredScheduleFields {
  readonly fields: ScheduleFields;
  readonly changedAt: string;
}

export interface ScheduleEdit {
  readonly scheduleId: string;
  readonly earlier: ScheduleFields;
  readonly after: ScheduleFields;
  readonly changedAt: string;
}

export interface ScheduleEditRestore extends ScheduleEdit {
  readonly eventId: string;
  readonly activeScheduledTaskLimit?: number | undefined;
}

const fieldsOfRow = ({
  action,
  text,
  promptOrigin,
  nextDueAt,
  recurrence,
  recurrenceTimeZone,
  localTimeZone,
  changedAt,
}: ScheduleRow): StoredScheduleFields => ({
  fields: {
    action,
    text,
    promptOrigin,
    nextDueAt,
    recurrence,
    recurrenceTimeZone,
    localTimeZone,
  },
  changedAt,
});

export const sameScheduleFields = (
  first: ScheduleFields,
  second: ScheduleFields
) =>
  Object.entries(first).every(
    ([field, value]) => second[field as keyof ScheduleFields] === value
  );

const isStillAsEdited = (
  row: ScheduleRow,
  { after, changedAt }: ScheduleEdit
) => {
  const stored = fieldsOfRow(row);
  return (
    stored.changedAt === changedAt && sameScheduleFields(stored.fields, after)
  );
};

type ScheduleQueries = Effect.Success<ReturnType<typeof makeScheduleQueries>>;

type InTransaction = <A, E, R>(
  work: Effect.Effect<A, E, R>
) => Effect.Effect<A, E | SqlError, R>;

const isAfter = (instant: string, now: DateTime.Utc) =>
  DateTime.isGreaterThan(DateTime.makeUnsafe(instant), now);

const restoredDueAt = (
  row: ScheduleRow,
  earlier: ScheduleFields,
  now: DateTime.Utc
) => {
  if (isAfter(earlier.nextDueAt, now)) {
    return Option.some(earlier.nextDueAt);
  }
  const { repeat } = toSchedule({ ...row, ...earlier });
  return Option.fromNullishOr(repeat).pipe(
    Option.map(({ rule, timeZone }) =>
      DateTime.formatIso(nextOccurrence(rule, now, timeZone))
    )
  );
};

export const makeScheduleEdits = (
  queries: ScheduleQueries,
  journal: Journal["Service"],
  inTransaction: InTransaction
) => {
  const storedFieldsOf = (scheduleId: string) =>
    queries.activeRowById(scheduleId).pipe(Effect.map(Option.map(fieldsOfRow)));

  const restorableEditOf = Effect.fnUntraced(function* restorableEditOf(
    edit: ScheduleEdit
  ) {
    const { scheduleId, earlier } = edit;
    const active = yield* queries.activeRowById(scheduleId);
    const now = yield* DateTime.now;
    if (
      Option.isNone(active) ||
      !isStillAsEdited(active.value, edit) ||
      !isAfter(active.value.nextDueAt, now)
    ) {
      return Option.none<{ row: ScheduleRow; nextDueAt: string }>();
    }
    return restoredDueAt(active.value, earlier, now).pipe(
      Option.map((nextDueAt) => ({ row: active.value, nextDueAt }))
    );
  });

  const isUnchangedSinceEdit = (edit: ScheduleEdit) =>
    restorableEditOf(edit).pipe(Effect.map(Option.isSome));

  const restoreEdit = Effect.fnUntraced(function* restoreEdit(
    request: ScheduleEditRestore
  ) {
    const restorable = yield* restorableEditOf(request);
    if (Option.isNone(restorable)) {
      return false;
    }
    const { row, nextDueAt } = restorable.value;
    const runPrompt = actionColumnOfTag("RunPrompt");
    if (
      row.setBy === "owner" &&
      request.earlier.action === runPrompt &&
      row.action !== runPrompt
    ) {
      yield* queries.requireRoomForScheduledTask(
        request.activeScheduledTaskLimit
      );
    }
    yield* queries.updateActive(request.scheduleId, {
      ...request.earlier,
      nextDueAt,
      changedAt: DateTime.formatIso(yield* DateTime.now),
    });
    yield* journal.append({
      _tag: "ScheduleChanged",
      eventId: request.eventId,
      scheduleId: request.scheduleId,
    });
    return true;
  });

  return {
    storedFieldsOf,
    isUnchangedSinceEdit,
    restoreEditIfUnchanged: (request: ScheduleEditRestore) =>
      inTransaction(restoreEdit(request)),
  };
};
