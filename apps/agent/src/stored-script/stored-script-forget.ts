import { sql } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";

const withoutCurrentVersion = sql`state <> 'stopped' AND NOT EXISTS (SELECT 1 FROM stored_script_versions v WHERE v.stored_script_id = stored_scripts.stored_script_id AND v.version = stored_scripts.version)`;

export const settleStoredScriptsAfterForget = Effect.fnUntraced(
  function* settleStoredScriptsAfterForget() {
    const { database } = yield* AgentStorage;
    yield* database.run(
      sql`UPDATE schedules SET state = 'cancelled' WHERE state = 'active' AND action = 'run_stored_script' AND text IN (SELECT stored_script_id FROM stored_scripts WHERE ${withoutCurrentVersion})`
    );
    yield* database.run(
      sql`UPDATE stored_scripts SET state = 'stopped' WHERE ${withoutCurrentVersion}`
    );
    yield* database.run(
      sql`UPDATE stored_scripts SET forget_count = forget_count + 1`
    );
  }
);
