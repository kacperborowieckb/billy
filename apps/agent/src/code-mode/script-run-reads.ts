import { eq, sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { scriptRunReads } from "./script-run-reads-schema.ts";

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

export const recordIdsReadByScripts = Effect.fnUntraced(
  function* recordIdsReadByScripts(turnEventId: string) {
    const { database } = yield* AgentStorage;
    const rows = yield* database
      .select({ recordId: scriptRunReads.recordId })
      .from(scriptRunReads)
      .where(eq(scriptRunReads.eventId, turnEventId));
    return rows.map(({ recordId }) => recordId);
  }
);
