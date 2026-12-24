import { and, eq, ne } from "drizzle-orm";
import { Effect } from "effect";

import { isGoalWorkLive } from "../goal-work/live-goal-work.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { schedules } from "../personal-agent/storage-schema.ts";
import { actionColumnOfTag } from "../schedule/schedule-action.ts";
import { triggers } from "../trigger/trigger-schema.ts";
import { jobOfRow } from "./background-job-row.ts";
import type { BackgroundJob } from "./background-job-row.ts";
import { backgroundJobs } from "./background-job-schema.ts";

type Database = AgentStorage["Service"]["database"];

export const hasLiveSubject = Effect.fnUntraced(function* hasLiveSubject(
  database: Database,
  {
    origin,
    subjectId,
    startContext,
  }: Pick<BackgroundJob, "origin" | "startContext" | "subjectId">
) {
  if (subjectId === null) {
    return true;
  }
  if (origin === "schedule") {
    const rows = yield* database
      .select({ id: schedules.scheduleId })
      .from(schedules)
      .where(
        and(
          eq(schedules.scheduleId, subjectId),
          ne(schedules.state, "cancelled"),
          eq(schedules.action, actionColumnOfTag("RunPrompt")),
          eq(schedules.promptOrigin, "owner_asked")
        )
      );
    return rows.length > 0;
  }
  if (origin === "trigger") {
    const rows = yield* database
      .select({ id: triggers.triggerId })
      .from(triggers)
      .where(
        and(eq(triggers.triggerId, subjectId), ne(triggers.state, "stopped"))
      );
    return rows.length > 0;
  }
  return origin === "goal_plan"
    ? yield* isGoalWorkLive(database, subjectId, startContext)
    : true;
});

export const jobsWithoutLiveGoalIn = Effect.fnUntraced(
  function* jobsWithoutLiveGoalIn(database: Database) {
    const running = yield* database
      .select()
      .from(backgroundJobs)
      .where(
        and(
          eq(backgroundJobs.origin, "goal_plan"),
          eq(backgroundJobs.status, "running")
        )
      );
    return yield* Effect.filter(running.map(jobOfRow), (job) =>
      hasLiveSubject(database, job).pipe(Effect.map((isLive) => !isLive))
    );
  }
);
