import { DateTime, Effect, Option, Schema } from "effect";
import type { SqlError } from "effect/sql/SqlError";

import type { Journal } from "../journal/journal.ts";
import type { proactiveHoldReasons } from "../personal-agent/storage-values.ts";
import { nextOccurrence } from "../time/next-occurrence.ts";
import type { makeScheduleQueries } from "./schedule-queries.ts";
import { toSchedule } from "./schedule.ts";

export interface ScheduleHold {
  readonly scheduleId: string;
  readonly fromDueAt: string;
  readonly toDueAt: DateTime.Utc;
  readonly reason: (typeof proactiveHoldReasons)[number];
  readonly eventId: string;
}

export const MovedScheduleSchema = Schema.Struct({
  scheduleId: Schema.String,
  recurrence: Schema.String,
  earlierTimeZone: Schema.String,
  earlierDueAt: Schema.String,
  changedAt: Schema.String,
});

export type MovedSchedule = typeof MovedScheduleSchema.Type;

export interface TimeZoneMoveBack {
  readonly moved: readonly MovedSchedule[];
  readonly movedTo: string;
  readonly eventId: string;
}

type ScheduleQueries = Effect.Success<ReturnType<typeof makeScheduleQueries>>;

type InTransaction = <A, E, R>(
  work: Effect.Effect<A, E, R>
) => Effect.Effect<A, E | SqlError, R>;

export const makeScheduleMoves = (
  queries: ScheduleQueries,
  journal: Journal["Service"],
  inTransaction: InTransaction
) => {
  const moveRepeatingInTransaction = Effect.fnUntraced(
    function* moveRepeatingInTransaction(
      timeZone: DateTime.TimeZone.Named,
      eventId: string
    ) {
      const now = yield* DateTime.now;
      const zoneName = DateTime.zoneToString(timeZone);
      const rows = yield* queries.activeRepeatingOutsideZone(zoneName);
      const moved: MovedSchedule[] = [];
      for (const row of rows) {
        const { rule } = Option.getOrThrow(
          Option.fromNullishOr(toSchedule(row).repeat)
        );
        yield* queries.updateActive(row.scheduleId, {
          nextDueAt: DateTime.formatIso(nextOccurrence(rule, now, timeZone)),
          recurrenceTimeZone: zoneName,
          changedAt: DateTime.formatIso(now),
        });
        yield* journal.append({
          _tag: "ScheduleChanged",
          eventId,
          scheduleId: row.scheduleId,
        });
        if (row.recurrence !== null && row.recurrenceTimeZone !== null) {
          moved.push({
            scheduleId: row.scheduleId,
            recurrence: row.recurrence,
            earlierTimeZone: row.recurrenceTimeZone,
            earlierDueAt: row.nextDueAt,
            changedAt: DateTime.formatIso(now),
          });
        }
      }
      return moved;
    }
  );

  const moveBackInTransaction = Effect.fnUntraced(
    function* moveBackInTransaction({
      moved,
      movedTo,
      eventId,
    }: TimeZoneMoveBack) {
      const now = yield* DateTime.now;
      for (const earlier of moved) {
        const row = yield* queries.activeRowById(earlier.scheduleId);
        if (
          Option.isNone(row) ||
          row.value.recurrence !== earlier.recurrence ||
          row.value.recurrenceTimeZone !== movedTo
        ) {
          continue;
        }
        const { rule, timeZone } = Option.getOrThrow(
          Option.fromNullishOr(
            toSchedule({
              ...row.value,
              recurrenceTimeZone: earlier.earlierTimeZone,
            }).repeat
          )
        );
        const keepsEarlierDue =
          row.value.changedAt === earlier.changedAt &&
          DateTime.isGreaterThan(
            DateTime.makeUnsafe(earlier.earlierDueAt),
            now
          );
        yield* queries.updateActive(earlier.scheduleId, {
          nextDueAt: keepsEarlierDue
            ? earlier.earlierDueAt
            : DateTime.formatIso(nextOccurrence(rule, now, timeZone)),
          recurrenceTimeZone: earlier.earlierTimeZone,
          changedAt: DateTime.formatIso(now),
        });
        yield* journal.append({
          _tag: "ScheduleChanged",
          eventId,
          scheduleId: earlier.scheduleId,
        });
      }
    }
  );

  const holdInTransaction = Effect.fnUntraced(function* holdInTransaction(
    request: ScheduleHold
  ) {
    const recorded = (yield* journal.readForEvent(request.eventId)).find(
      ({ record }) =>
        record._tag === "ProactiveMessageHeld" &&
        record.scheduleId === request.scheduleId
    );
    const toDueAt =
      recorded?.record._tag === "ProactiveMessageHeld"
        ? recorded.record.toDueAt
        : DateTime.formatIso(request.toDueAt);
    const held = yield* queries.updateDue(
      request.scheduleId,
      request.fromDueAt,
      {
        nextDueAt: toDueAt,
        changedAt: DateTime.formatIso(yield* DateTime.now),
      }
    );
    if (Option.isNone(held)) {
      return Option.none<string>();
    }
    if (recorded === undefined) {
      yield* journal.append({
        _tag: "ProactiveMessageHeld",
        eventId: request.eventId,
        scheduleId: request.scheduleId,
        fromDueAt: request.fromDueAt,
        toDueAt,
        reason: request.reason,
      });
    }
    return Option.some(toDueAt);
  });

  return {
    moveRepeatingToTimeZone: (
      timeZone: DateTime.TimeZone.Named,
      eventId: string
    ) => inTransaction(moveRepeatingInTransaction(timeZone, eventId)),
    moveBackToTimeZones: (request: TimeZoneMoveBack) =>
      inTransaction(moveBackInTransaction(request)),
    hold: (request: ScheduleHold) => inTransaction(holdInTransaction(request)),
  };
};
