import { sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";

export const recordScriptRunReads = Effect.fnUntraced(
  function* recordScriptRunReads(
    recordIds: readonly string[],
    turnEventId: string
  ) {
    const { database } = yield* AgentStorage;
    yield* database.run(
      sql`INSERT OR IGNORE INTO script_run_reads (event_id, record_id)
        SELECT ${turnEventId}, value FROM json_each(${JSON.stringify(recordIds)})`
    );
  }
);
