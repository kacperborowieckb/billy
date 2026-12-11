import { eq } from "drizzle-orm";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { turnOutsideChanges } from "../personal-agent/turn-progress-schema.ts";

type Database = AgentStorage["Service"]["database"];

export const deleteUnaskedChangesOf = (database: Database, jobId: string) =>
  database
    .delete(turnOutsideChanges)
    .where(eq(turnOutsideChanges.eventId, jobId));
