import {
  and,
  asc,
  count,
  eq,
  isNotNull,
  isNull,
  lte,
  ne,
  notExists,
} from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { earliestApprovalExpiryAt } from "../approval/approval-expiry.ts";
import { earliestReminderAt } from "../approval/approval-reminder.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { inboxEvents, schedules } from "../personal-agent/storage-schema.ts";
import { ActiveScheduledTaskLimitReached } from "./active-scheduled-task-limit-reached.ts";
import { earlierOf, makeOutcomeAlarmQueries } from "./outcome-alarm-queries.ts";
import { actionColumnOfTag } from "./schedule-action.ts";
import { makeScheduleOpenLoopLinks } from "./schedule-open-loop-links.ts";
import { toSchedule } from "./schedule.ts";

export type ScheduleRow = typeof schedules.$inferSelect;

export type ScheduleRowValues = Partial<
  Omit<ScheduleRow, "scheduleId" | "ownerId" | "createdAt" | "sourceEventId">
>;

const firstOf = <Row>(rows: readonly Row[]) => Option.fromNullishOr(rows[0]);

export const makeScheduleQueries = Effect.fnUntraced(
  function* makeScheduleQueries(ownerId: OwnerId) {
    const { database } = yield* AgentStorage;
    const links = yield* makeScheduleOpenLoopLinks(ownerId);
    const { withOpenLoops } = links;

    const ownRow = (scheduleId: string) =>
      and(eq(schedules.ownerId, ownerId), eq(schedules.scheduleId, scheduleId));

    const activeRow = (scheduleId: string) =>
      and(ownRow(scheduleId), eq(schedules.state, "active"));

    const cancelledRow = (scheduleId: string) =>
      and(ownRow(scheduleId), eq(schedules.state, "cancelled"));

    const inactiveRow = (scheduleId: string) =>
      and(ownRow(scheduleId), ne(schedules.state, "active"));

    const dueRow = (scheduleId: string, dueAt: string) =>
      and(activeRow(scheduleId), eq(schedules.nextDueAt, dueAt));

    const hasNoInboxEventForDueInstant = notExists(
      database
        .select({ one: inboxEvents.eventId })
        .from(inboxEvents)
        .where(
          and(
            eq(inboxEvents.scheduleId, schedules.scheduleId),
            eq(inboxEvents.dueAt, schedules.nextDueAt)
          )
        )
    );

    const unfiredActive = and(
      eq(schedules.ownerId, ownerId),
      eq(schedules.state, "active"),
      hasNoInboxEventForDueInstant
    );

    const listActive = database
      .select()
      .from(schedules)
      .where(and(eq(schedules.ownerId, ownerId), eq(schedules.state, "active")))
      .orderBy(asc(schedules.nextDueAt), asc(schedules.createdAt))
      .pipe(Effect.flatMap(withOpenLoops));

    const countActiveScheduledTasks = database
      .select({ active: count() })
      .from(schedules)
      .where(
        and(
          eq(schedules.ownerId, ownerId),
          eq(schedules.action, actionColumnOfTag("RunPrompt")),
          eq(schedules.setBy, "owner"),
          eq(schedules.state, "active")
        )
      )
      .pipe(Effect.map(([row]) => row?.active ?? 0));

    const requireRoomForScheduledTask = Effect.fnUntraced(
      function* requireRoomForScheduledTask(limit: number | undefined) {
        if (
          limit !== undefined &&
          (yield* countActiveScheduledTasks) >= limit
        ) {
          return yield* new ActiveScheduledTaskLimitReached({ limit });
        }
      }
    );

    const byId = (scheduleId: string) =>
      database
        .select()
        .from(schedules)
        .where(ownRow(scheduleId))
        .pipe(
          Effect.flatMap(withOpenLoops),
          Effect.map((rows) => firstOf(rows))
        );

    const sourceEventIdOf = (scheduleId: string) =>
      database
        .select({ sourceEventId: schedules.sourceEventId })
        .from(schedules)
        .where(ownRow(scheduleId))
        .pipe(Effect.map(([row]) => row?.sourceEventId));

    const activeRowById = (scheduleId: string) =>
      database
        .select()
        .from(schedules)
        .where(activeRow(scheduleId))
        .pipe(Effect.map(firstOf));

    const cancelledRowById = (scheduleId: string) =>
      database
        .select()
        .from(schedules)
        .where(cancelledRow(scheduleId))
        .pipe(Effect.map(firstOf));

    const dueRowById = (scheduleId: string, dueAt: string) =>
      database
        .select()
        .from(schedules)
        .where(dueRow(scheduleId, dueAt))
        .pipe(Effect.map(firstOf));

    const findByRequest = (sourceEventId: string, requestKey: string) =>
      database
        .select()
        .from(schedules)
        .where(
          and(
            eq(schedules.ownerId, ownerId),
            eq(schedules.sourceEventId, sourceEventId),
            eq(schedules.requestKey, requestKey)
          )
        )
        .pipe(Effect.map(firstOf));

    const earliestUnfiredDueAt = database
      .select({ nextDueAt: schedules.nextDueAt })
      .from(schedules)
      .where(unfiredActive)
      .orderBy(asc(schedules.nextDueAt))
      .limit(1)
      .pipe(
        Effect.map((rows) =>
          firstOf(rows).pipe(
            Option.map(({ nextDueAt }) => DateTime.makeUnsafe(nextDueAt))
          )
        )
      );

    const { earliestOutcomeAlarmAt } = makeOutcomeAlarmQueries(database);

    const earliestAlarmAt = Effect.all([
      earliestUnfiredDueAt,
      earliestOutcomeAlarmAt,
      earliestApprovalExpiryAt(database),
      earliestReminderAt(database),
    ]).pipe(
      Effect.map(([dueAt, outcomeAt, expiryAt, reminderAt]) =>
        earlierOf(earlierOf(dueAt, outcomeAt), earlierOf(expiryAt, reminderAt))
      )
    );

    const unfiredDueBy = (now: DateTime.Utc) =>
      database
        .select()
        .from(schedules)
        .where(
          and(unfiredActive, lte(schedules.nextDueAt, DateTime.formatIso(now)))
        )
        .orderBy(asc(schedules.nextDueAt), asc(schedules.createdAt))
        .pipe(Effect.map((rows) => rows.map((row) => toSchedule(row))));

    const activeAgentDueBy = (until: DateTime.Utc) =>
      database
        .select()
        .from(schedules)
        .where(
          and(
            eq(schedules.ownerId, ownerId),
            eq(schedules.state, "active"),
            eq(schedules.setBy, "agent"),
            lte(schedules.nextDueAt, DateTime.formatIso(until))
          )
        )
        .orderBy(asc(schedules.nextDueAt), asc(schedules.createdAt))
        .pipe(Effect.flatMap(withOpenLoops));

    const activeCheckInsDueBy = (until: DateTime.Utc) =>
      database
        .select()
        .from(schedules)
        .where(
          and(
            eq(schedules.ownerId, ownerId),
            eq(schedules.state, "active"),
            eq(schedules.action, "check_in"),
            lte(schedules.nextDueAt, DateTime.formatIso(until))
          )
        )
        .orderBy(asc(schedules.nextDueAt), asc(schedules.createdAt))
        .pipe(Effect.flatMap(withOpenLoops));

    const activeRepeatingOutsideZone = (zoneName: string) =>
      database
        .select()
        .from(schedules)
        .where(
          and(
            eq(schedules.ownerId, ownerId),
            eq(schedules.state, "active"),
            isNotNull(schedules.recurrence),
            ne(schedules.recurrenceTimeZone, zoneName)
          )
        );

    const activeOneTimeOutsideZone = (zoneName: string) =>
      database
        .select()
        .from(schedules)
        .where(
          and(
            eq(schedules.ownerId, ownerId),
            eq(schedules.state, "active"),
            isNull(schedules.recurrence),
            ne(schedules.localTimeZone, zoneName)
          )
        );

    const insert = (values: typeof schedules.$inferInsert) =>
      database
        .insert(schedules)
        .values(values)
        .onConflictDoNothing({
          target: [schedules.sourceEventId, schedules.requestKey],
        })
        .returning()
        .pipe(Effect.map(firstOf));

    const updateActive = (scheduleId: string, values: ScheduleRowValues) =>
      database
        .update(schedules)
        .set(values)
        .where(activeRow(scheduleId))
        .returning()
        .pipe(Effect.map(firstOf));

    const updateCancelled = (scheduleId: string, values: ScheduleRowValues) =>
      database
        .update(schedules)
        .set(values)
        .where(cancelledRow(scheduleId))
        .returning()
        .pipe(Effect.map(firstOf));

    const updateInactive = (scheduleId: string, values: ScheduleRowValues) =>
      database
        .update(schedules)
        .set(values)
        .where(inactiveRow(scheduleId))
        .returning()
        .pipe(Effect.map(firstOf));

    const updateDue = (
      scheduleId: string,
      dueAt: string,
      values: ScheduleRowValues
    ) =>
      database
        .update(schedules)
        .set(values)
        .where(dueRow(scheduleId, dueAt))
        .returning()
        .pipe(Effect.map(firstOf));

    return {
      listActive,
      ...links,
      requireRoomForScheduledTask,
      byId,
      sourceEventIdOf,
      activeRowById,
      cancelledRowById,
      dueRowById,
      findByRequest,
      earliestAlarmAt,
      unfiredDueBy,
      activeAgentDueBy,
      activeCheckInsDueBy,
      activeRepeatingOutsideZone,
      activeOneTimeOutsideZone,
      insert,
      updateActive,
      updateCancelled,
      updateInactive,
      updateDue,
    };
  }
);
