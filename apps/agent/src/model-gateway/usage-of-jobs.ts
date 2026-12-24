import { and, eq, exists, inArray, like, sql } from "drizzle-orm";
import { Effect } from "effect";

import { backgroundJobs } from "../background-job/background-job-schema.ts";
import type { JobOrigin } from "../background-job/background-job-values.ts";
import { jobTurnEventIdPrefixOf } from "../background-job/job-turn-event-id.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { modelUsage } from "../personal-agent/storage-schema.ts";
import type { UsageTask } from "../personal-agent/storage-values.ts";

export const isUsageOfJobFrom = (
  database: AgentStorage["Service"]["database"],
  origin: JobOrigin
) =>
  exists(
    database
      .select({ found: sql`1` })
      .from(backgroundJobs)
      .where(
        and(
          eq(backgroundJobs.origin, origin),
          sql`${modelUsage.eventId} LIKE ${backgroundJobs.jobId} || ':%'`
        )
      )
  );

export const jobHasUsage = (
  database: AgentStorage["Service"]["database"],
  jobId: string,
  tasks: readonly UsageTask[]
) =>
  database
    .select({ sequence: modelUsage.sequence })
    .from(modelUsage)
    .where(
      and(
        inArray(modelUsage.task, tasks),
        like(modelUsage.eventId, `${jobTurnEventIdPrefixOf(jobId)}%`)
      )
    )
    .limit(1)
    .pipe(Effect.map((rows) => rows.length > 0));
