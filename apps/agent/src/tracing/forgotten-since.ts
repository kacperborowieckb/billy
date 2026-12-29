import { sql } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";

export const wroteForgottenSince = Effect.fnUntraced(
  function* wroteForgottenSince(
    database: AgentStorage["Service"]["database"],
    sinceMillis: number
  ) {
    const since = DateTime.formatIso(DateTime.makeUnsafe(sinceMillis));
    const entries = yield* database.all(
      sql`SELECT 1 FROM journal_entries WHERE kind = 'Forgotten' AND sequence > coalesce((SELECT sequence FROM journal_entries WHERE recorded_at < ${since} ORDER BY sequence DESC LIMIT 1), 0) LIMIT 1`
    );
    return entries.length > 0;
  }
);
