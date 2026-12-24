import { eq, inArray } from "drizzle-orm";
import { Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { backgroundJobChanges } from "./background-job-schema.ts";

type Database = AgentStorage["Service"]["database"];

export const forgetToldJobChanges = (
  database: Database,
  changeIds: readonly string[]
) =>
  database
    .delete(backgroundJobChanges)
    .where(inArray(backgroundJobChanges.changeId, [...changeIds]))
    .pipe(Effect.asVoid);

export const deleteChangesOfJob = (database: Database, jobId: string) =>
  database
    .delete(backgroundJobChanges)
    .where(eq(backgroundJobChanges.jobId, jobId));
