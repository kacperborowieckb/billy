import { and, eq, isNull, ne } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { backgroundJobs } from "./background-job-schema.ts";
import type { InstanceDeleteRetry } from "./instance-delete-retry.ts";
import { instanceDeleteDueAt } from "./job-alarm.ts";
import { everyInstanceIdOf } from "./job-runner-id.ts";
import { deleteUnaskedChangesOf } from "./job-unasked-changes.ts";
import type { JobWorkflows } from "./job-workflows.ts";

interface EndedJobInstanceServices {
  readonly database: AgentStorage["Service"]["database"];
  readonly workflows: JobWorkflows["Service"];
  readonly deleteRetry: InstanceDeleteRetry["Service"];
}

export const endedJobInstancesOf = ({
  database,
  workflows,
  deleteRetry,
}: EndedJobInstanceServices) => {
  const endedWithInstance = database
    .select({
      jobId: backgroundJobs.jobId,
      runnerNumber: backgroundJobs.runnerNumber,
      lastPartNumber: backgroundJobs.lastPartNumber,
      endedAt: backgroundJobs.endedAt,
    })
    .from(backgroundJobs)
    .where(
      and(
        ne(backgroundJobs.status, "running"),
        ne(backgroundJobs.status, "forgotten"),
        isNull(backgroundJobs.instanceDeletedAt)
      )
    );

  const deleteEndedInstances = Effect.fnUntraced(function* deleteEndedInstances(
    delayMillis: number
  ) {
    const now = yield* DateTime.now;
    const due = (yield* endedWithInstance).filter(({ endedAt }) =>
      Option.fromNullishOr(endedAt).pipe(
        Option.flatMap((ended) => DateTime.make(ended)),
        Option.exists((ended) =>
          DateTime.isLessThanOrEqualTo(
            instanceDeleteDueAt(ended, delayMillis),
            now
          )
        )
      )
    );
    let failed = false;
    for (const ended of due) {
      const { jobId } = ended;
      const deleted = yield* workflows
        .deleteInstances(everyInstanceIdOf(ended))
        .pipe(
          Effect.as(true),
          Effect.catchTag("JobWorkflowFailed", (failure) =>
            Effect.logWarning(
              "The Workflow instance of an ended job was not deleted",
              {
                jobId,
                cause: failure.cause,
              }
            ).pipe(Effect.as(false))
          )
        );
      if (deleted) {
        yield* deleteUnaskedChangesOf(database, jobId);
        yield* database
          .update(backgroundJobs)
          .set({ instanceDeletedAt: DateTime.formatIso(now) })
          .where(eq(backgroundJobs.jobId, jobId));
      } else {
        failed = true;
      }
    }
    if (failed) {
      yield* deleteRetry.recordFailedDelete;
    } else if (due.length > 0) {
      yield* deleteRetry.recordDeleted;
    }
  });

  return { endedWithInstance, deleteEndedInstances };
};
