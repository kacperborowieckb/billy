import { eq, inArray, notInArray, or } from "drizzle-orm";
import { Effect } from "effect";

import { isOwnWorkPausedIn } from "../own-work/own-work-state.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  backgroundJobMessages,
  backgroundJobs,
} from "./background-job-schema.ts";
import { originsOfOwnJobs } from "./background-job-values.ts";

export const outsideHeldJobsIn = (
  database: AgentStorage["Service"]["database"]
) =>
  isOwnWorkPausedIn(database).pipe(
    Effect.map((paused) =>
      paused
        ? or(
            eq(backgroundJobMessages.answersTap, true),
            notInArray(
              backgroundJobMessages.jobId,
              database
                .select({ jobId: backgroundJobs.jobId })
                .from(backgroundJobs)
                .where(inArray(backgroundJobs.origin, [...originsOfOwnJobs]))
            )
          )
        : undefined
    )
  );
