import { and, eq, inArray } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { schedules } from "../personal-agent/storage-schema.ts";
import { plannedJobs } from "./planned-job-schema.ts";
import type { PlannedJobState } from "./planned-job-values.ts";

type Database = AgentStorage["Service"]["database"];

const statesThatCanOpen = [
  "open",
  "replaced",
  "stopped",
] as const satisfies readonly PlannedJobState[];

export const cancelSchedulesOfPlannedJobs = Effect.fnUntraced(
  function* cancelSchedulesOfPlannedJobs(
    database: Database,
    plannedJobIds: readonly string[]
  ) {
    yield* database
      .update(schedules)
      .set({
        state: "cancelled",
        changedAt: DateTime.formatIso(yield* DateTime.now),
      })
      .where(
        and(
          eq(schedules.action, "planned_job"),
          eq(schedules.state, "active"),
          inArray(schedules.text, [...plannedJobIds])
        )
      );
  }
);

export const closePlannedJobsOf = Effect.fnUntraced(
  function* closePlannedJobsOf(database: Database, goalPlanId: string) {
    const closed = yield* database
      .update(plannedJobs)
      .set({
        state: "closed",
        changedAt: DateTime.formatIso(yield* DateTime.now),
      })
      .where(
        and(
          eq(plannedJobs.goalPlanId, goalPlanId),
          inArray(plannedJobs.state, [...statesThatCanOpen])
        )
      )
      .returning({ plannedJobId: plannedJobs.plannedJobId });
    yield* cancelSchedulesOfPlannedJobs(
      database,
      closed.map(({ plannedJobId }) => plannedJobId)
    );
  }
);
