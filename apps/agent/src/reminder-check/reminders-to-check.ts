import { and, asc, eq, gt, notExists, sql } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { schedules } from "../personal-agent/storage-schema.ts";
import { actionColumnOfTag } from "../schedule/schedule-action.ts";
import { reminderChecks } from "./reminder-check-schema.ts";

type Database = AgentStorage["Service"]["database"];

const checkAtColumn = (leadMillis: number) =>
  sql<string>`strftime('%Y-%m-%dT%H:%M:%fZ', ${schedules.nextDueAt}, ${`-${leadMillis / 1000} seconds`})`;

const isUnchecked = (database: Database) =>
  notExists(
    database
      .select({ one: reminderChecks.checkId })
      .from(reminderChecks)
      .where(
        and(
          eq(reminderChecks.scheduleId, schedules.scheduleId),
          eq(reminderChecks.dueAt, schedules.nextDueAt)
        )
      )
  );

export const remindersToCheck = Effect.fnUntraced(function* remindersToCheck(
  database: Database,
  leadMillis: number
) {
  const checkAt = checkAtColumn(leadMillis);
  return yield* database
    .select({ reminder: schedules, checkAt })
    .from(schedules)
    .where(
      and(
        eq(schedules.state, "active"),
        eq(schedules.setBy, "owner"),
        eq(schedules.action, actionColumnOfTag("SendText")),
        gt(schedules.nextDueAt, DateTime.formatIso(yield* DateTime.now)),
        sql`${schedules.changedAt} <= ${checkAt}`,
        isUnchecked(database)
      )
    )
    .orderBy(asc(schedules.nextDueAt), asc(schedules.createdAt));
});

export const reminderCheckAlarmAt = (database: Database, leadMillis: number) =>
  remindersToCheck(database, leadMillis).pipe(
    Effect.map(([next]) =>
      Option.fromNullishOr(next).pipe(
        Option.map(({ checkAt }) => DateTime.makeUnsafe(checkAt))
      )
    )
  );
