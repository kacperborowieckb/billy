import { and, eq, exists, or, sql } from "drizzle-orm";

import { backgroundJobs } from "../background-job/background-job-schema.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { modelUsage } from "../personal-agent/storage-schema.ts";

export const isScheduledTaskUsage = (
  database: AgentStorage["Service"]["database"]
) =>
  or(
    eq(modelUsage.task, "scheduled_task"),
    exists(
      database
        .select({ found: sql`1` })
        .from(backgroundJobs)
        .where(
          and(
            eq(backgroundJobs.origin, "schedule"),
            sql`${modelUsage.eventId} LIKE ${backgroundJobs.jobId} || ':%'`
          )
        )
    )
  );
