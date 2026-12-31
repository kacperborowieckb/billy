import { sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";

export const answeredEventIdsOf = Effect.fnUntraced(
  function* answeredEventIdsOf(turnEventIds: readonly string[]) {
    const { database } = yield* AgentStorage;
    const rows = yield* database.all<{ id: string }>(
      sql`SELECT json_extract(record, '$.eventId') AS id FROM journal_entries WHERE kind = 'AnsweredByTurn' AND json_extract(record, '$.turnEventId') IN (SELECT value FROM json_each(${JSON.stringify(turnEventIds)}))`
    );
    return rows.map(({ id }) => id);
  }
);
