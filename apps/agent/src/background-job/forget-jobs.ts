import { inArray } from "drizzle-orm";
import { Effect } from "effect";

import { deletePartsOf } from "../job-part/job-parts.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { backgroundJobs } from "./background-job-schema.ts";
import { deleteFormsOf } from "./job-forms.ts";
import { endedContent } from "./job-rows.ts";
import { jobTurnEventIdsUpTo } from "./job-turn-event-id.ts";

export const forgetJobs = Effect.fnUntraced(function* forgetJobs(
  database: AgentStorage["Service"]["database"],
  forgetId: string,
  jobIds: readonly string[]
) {
  const forgotten = yield* database
    .update(backgroundJobs)
    .set({ ...endedContent, status: "forgotten", forgetId })
    .where(inArray(backgroundJobs.jobId, [...jobIds]))
    .returning({
      jobId: backgroundJobs.jobId,
      stepsDone: backgroundJobs.stepsDone,
    });
  yield* deletePartsOf(database, jobIds);
  yield* deleteFormsOf(database, jobIds);
  return forgotten.flatMap(({ jobId, stepsDone }) =>
    jobTurnEventIdsUpTo(jobId, stepsDone + 1)
  );
});
