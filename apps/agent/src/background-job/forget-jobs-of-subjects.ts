import { inArray, or } from "drizzle-orm";
import { Effect } from "effect";

import type { ForgetScope } from "../forget/forget-plan.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { backgroundJobs } from "./background-job-schema.ts";
import { endedContent } from "./job-rows.ts";
import { jobTurnEventIdsUpTo } from "./job-turn-event-id.ts";

export const forgetJobsOfSubjects = Effect.fnUntraced(
  function* forgetJobsOfSubjects(
    database: AgentStorage["Service"]["database"],
    forgetId: string,
    {
      goalPlanIds,
      scheduleIds,
      triggerIds,
    }: Pick<ForgetScope, "goalPlanIds" | "scheduleIds" | "triggerIds">
  ) {
    const forgotten = yield* database
      .update(backgroundJobs)
      .set({ ...endedContent, status: "forgotten", forgetId })
      .where(
        or(
          inArray(backgroundJobs.goalPlanId, [...goalPlanIds]),
          inArray(backgroundJobs.subjectId, [...scheduleIds, ...triggerIds])
        )
      )
      .returning({
        jobId: backgroundJobs.jobId,
        stepsDone: backgroundJobs.stepsDone,
      });
    return forgotten.flatMap(({ jobId, stepsDone }) =>
      jobTurnEventIdsUpTo(jobId, stepsDone + 1)
    );
  }
);
