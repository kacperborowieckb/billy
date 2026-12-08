import { sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";

export const fileDerivedRecordsOf = Effect.fnUntraced(
  function* fileDerivedRecordsOf(fileIds: readonly string[]) {
    const { database } = yield* AgentStorage;
    const copies = sql`(SELECT record_id FROM file_record_copies WHERE file_id IN (SELECT value FROM json_each(${JSON.stringify(fileIds)})))`;
    const notes = yield* database.all<{ id: string }>(
      sql`SELECT note_id AS id FROM notes WHERE note_id IN ${copies}`
    );
    const schedules = yield* database.all<{ id: string }>(
      sql`SELECT schedule_id AS id FROM schedules WHERE action IN ('send_text', 'run_prompt') AND schedule_id IN ${copies}`
    );
    const entries = yield* database.all<{ id: string }>(
      sql`SELECT entry_id AS id FROM tracker_entries WHERE entry_id IN ${copies}`
    );
    return {
      noteIds: notes.map(({ id }) => id).toSorted(),
      scheduleIds: schedules.map(({ id }) => id).toSorted(),
      trackerEntryIds: entries.map(({ id }) => id).toSorted(),
    };
  }
);
