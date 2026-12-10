import { and, asc, eq, ne, sql } from "drizzle-orm";
import { Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { storedTriggerOf } from "./trigger-rows.ts";
import { triggerFires, triggers, triggerVersions } from "./trigger-schema.ts";

export const makeWatchesFiredOn =
  (database: AgentStorage["Service"]["database"]) =>
  (recordIds: readonly string[]) =>
    database
      .selectDistinct({ triggers, trigger_versions: triggerVersions })
      .from(triggerFires)
      .innerJoin(triggers, eq(triggers.triggerId, triggerFires.triggerId))
      .innerJoin(
        triggerVersions,
        and(
          eq(triggerVersions.triggerId, triggerFires.triggerId),
          eq(triggerVersions.version, triggerFires.version)
        )
      )
      .where(
        and(
          ne(triggers.state, "stopped"),
          sql`EXISTS (SELECT 1 FROM json_each(${triggerFires.recordIds}) WHERE value IN (SELECT value FROM json_each(${JSON.stringify(recordIds)})))`
        )
      )
      .orderBy(asc(triggers.createdAt), asc(triggers.triggerId))
      .pipe(Effect.map((rows) => rows.map(storedTriggerOf)));
