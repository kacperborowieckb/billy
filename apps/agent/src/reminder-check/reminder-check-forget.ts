import { and, isNotNull, isNull, sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { reminderChecks } from "./reminder-check-schema.ts";

export const deleteUnusedReminderChecksOnForget = Effect.fnUntraced(
  function* deleteUnusedReminderChecksOnForget() {
    const { database } = yield* AgentStorage;
    yield* database
      .delete(reminderChecks)
      .where(isNull(reminderChecks.skippedAt));
  }
);

export const briefsQuotingTurns = Effect.fnUntraced(
  function* briefsQuotingTurns(turnEventIds: readonly string[]) {
    const { database } = yield* AgentStorage;
    const quoting = yield* database
      .select({ briefEventId: reminderChecks.briefEventId })
      .from(reminderChecks)
      .where(
        and(
          sql`${reminderChecks.turnEventId} IN (SELECT value FROM json_each(${JSON.stringify(turnEventIds)}))`,
          isNotNull(reminderChecks.shownAt)
        )
      );
    return quoting.flatMap(({ briefEventId }) =>
      briefEventId === null ? [] : [briefEventId]
    );
  }
);
