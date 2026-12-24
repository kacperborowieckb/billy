import { and, eq, notInArray } from "drizzle-orm";
import { Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { schedules } from "../personal-agent/storage-schema.ts";
import { plannedJobs } from "./planned-job-schema.ts";

export const settlePlannedJobsAfterForget = Effect.fnUntraced(
  function* settlePlannedJobsAfterForget() {
    const { database } = yield* AgentStorage;
    yield* database
      .delete(schedules)
      .where(
        and(
          eq(schedules.action, "planned_job"),
          notInArray(
            schedules.text,
            database.select({ id: plannedJobs.plannedJobId }).from(plannedJobs)
          )
        )
      );
    yield* database
      .delete(plannedJobs)
      .where(
        and(
          eq(plannedJobs.state, "open"),
          notInArray(
            plannedJobs.scheduleId,
            database.select({ id: schedules.scheduleId }).from(schedules)
          )
        )
      );
  }
);
