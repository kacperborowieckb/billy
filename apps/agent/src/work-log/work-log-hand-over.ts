import { sql } from "drizzle-orm";
import { Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";

type Database = AgentStorage["Service"]["database"];

const storesMadeFromEntries = ["work_log_entries", "planned_jobs"] as const;

export const handOverRecordIdsOf = Effect.fnUntraced(
  function* handOverRecordIdsOf(database: Database, entryId: string) {
    for (const store of storesMadeFromEntries) {
      const heldIds = sql`json_each(${sql.raw(store)}.record_ids)`;
      yield* database.run(
        sql`UPDATE ${sql.raw(store)} SET record_ids = (
            SELECT json_group_array(value) FROM (
              SELECT value FROM ${heldIds}
              UNION SELECT read.value FROM work_log_entries AS source, json_each(source.record_ids) AS read WHERE source.entry_id = ${entryId}
            )
          )
          WHERE EXISTS (SELECT 1 FROM ${heldIds} WHERE value = ${entryId})`
      );
    }
  }
);
