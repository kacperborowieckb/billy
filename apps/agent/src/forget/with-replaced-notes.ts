import { sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";

export const withReplacedNotes = Effect.fnUntraced(function* withReplacedNotes(
  noteIds: readonly string[]
) {
  const { database } = yield* AgentStorage;
  const rows = yield* database.all<{ id: string }>(
    sql`WITH RECURSIVE forgotten(id) AS (
      SELECT value FROM json_each(${JSON.stringify(noteIds)})
      UNION SELECT notes.note_id FROM notes JOIN forgotten ON notes.replaced_by_note_id = forgotten.id
    ) SELECT id FROM forgotten`
  );
  return rows.map(({ id }) => id).toSorted();
});
