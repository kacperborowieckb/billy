import { eq, isNull } from "drizzle-orm";
import { Effect } from "effect";

import type { Files } from "../file/files.ts";
import { deletePartsOf } from "../job-part/job-parts.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  backgroundJobMessages,
  backgroundJobs,
} from "./background-job-schema.ts";
import { deleteChangesOfJob } from "./job-change-rows.ts";
import { deleteFormCodesOf } from "./job-form-codes.ts";
import { deleteFormsOf } from "./job-forms.ts";
import { endedContent } from "./job-rows.ts";
import { everyInstanceIdOf } from "./job-runner-id.ts";
import type { jobSteeringStore } from "./job-steering.ts";
import { deleteUnaskedChangesOf } from "./job-unasked-changes.ts";
import type { JobWorkflows } from "./job-workflows.ts";
import { deletePicturesOf } from "./taken-pictures.ts";

interface JobStores {
  readonly database: AgentStorage["Service"]["database"];
  readonly workflows: JobWorkflows["Service"];
  readonly files: Files["Service"];
  readonly steering: ReturnType<typeof jobSteeringStore>;
}

export const forgottenJobsOf = ({
  database,
  workflows,
  files,
  steering,
}: JobStores) => {
  const markForgotten = (forgetId: string) =>
    database
      .update(backgroundJobs)
      .set({ ...endedContent, status: "forgotten", forgetId })
      .where(isNull(backgroundJobs.forgetId))
      .returning({
        jobId: backgroundJobs.jobId,
        stepsDone: backgroundJobs.stepsDone,
      })
      .pipe(
        Effect.tap((forgotten) =>
          Effect.gen(function* deleteWorkOfForgotten() {
            const jobIds = forgotten.map(({ jobId }) => jobId);
            yield* deletePartsOf(database, jobIds);
            yield* deleteFormsOf(database, jobIds);
            yield* deleteFormCodesOf(database, jobIds);
          })
        )
      );

  const deleteForgotten = Effect.fnUntraced(function* deleteForgotten(
    forgetId: string
  ) {
    const forgotten = yield* database
      .select({
        jobId: backgroundJobs.jobId,
        runnerNumber: backgroundJobs.runnerNumber,
        lastPartNumber: backgroundJobs.lastPartNumber,
      })
      .from(backgroundJobs)
      .where(eq(backgroundJobs.forgetId, forgetId));
    for (const instances of forgotten) {
      const { jobId } = instances;
      yield* workflows.deleteInstances(everyInstanceIdOf(instances));
      yield* database
        .delete(backgroundJobMessages)
        .where(eq(backgroundJobMessages.jobId, jobId));
      yield* deleteChangesOfJob(database, jobId);
      yield* steering.deleteOfJob(jobId);
      yield* deletePicturesOf(database, [jobId]);
      yield* deleteFormsOf(database, [jobId]);
      yield* deleteFormCodesOf(database, [jobId]);
      yield* files.deleteOfJob(jobId);
      yield* deleteUnaskedChangesOf(database, jobId);
      yield* database
        .delete(backgroundJobs)
        .where(eq(backgroundJobs.jobId, jobId));
    }
  });

  return { markForgotten, deleteForgotten };
};
