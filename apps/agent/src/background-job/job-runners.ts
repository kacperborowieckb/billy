import { and, eq, isNull, lte } from "drizzle-orm";
import { DateTime, Effect } from "effect";

import type { jobPartsOf } from "../job-part/job-parts.ts";
import type { OwnerId } from "../owner-id.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { backgroundJobs } from "./background-job-schema.ts";
import { jobRetryMinutes } from "./job-alarm.ts";
import { hasDueRunner, isRunningOutsideWait } from "./job-wait-conditions.ts";
import type { JobWorkflows } from "./job-workflows.ts";

interface JobRunnerServices {
  readonly database: AgentStorage["Service"]["database"];
  readonly workflows: JobWorkflows["Service"];
  readonly ownerId: OwnerId;
  readonly parts: Pick<ReturnType<typeof jobPartsOf>, "wakeOfJob">;
}

export const jobRunnersOf = ({
  database,
  workflows,
  ownerId,
  parts,
}: JobRunnerServices) => {
  const setDueAt = (runnerId: string, runnerDueAt: string | null) =>
    database
      .update(backgroundJobs)
      .set({ runnerDueAt })
      .where(eq(backgroundJobs.workflowInstanceId, runnerId));

  const startDueRunners = Effect.gen(function* startDueRunnersEffect() {
    const now = yield* DateTime.now;
    const due = yield* database
      .select({
        jobId: backgroundJobs.jobId,
        runnerId: backgroundJobs.workflowInstanceId,
        stepsDone: backgroundJobs.stepsDone,
      })
      .from(backgroundJobs)
      .where(
        and(
          hasDueRunner,
          lte(backgroundJobs.runnerDueAt, DateTime.formatIso(now))
        )
      );
    for (const { jobId, runnerId, stepsDone } of due) {
      yield* workflows
        .startOnce(runnerId, { ownerId, jobId, stepNumber: stepsDone + 1 })
        .pipe(
          Effect.andThen(setDueAt(runnerId, null)),
          Effect.catchTag("JobWorkflowFailed", ({ cause }) =>
            Effect.logWarning(
              "A job whose Wait ended was not started again; code tries again",
              { jobId, cause }
            ).pipe(
              Effect.andThen(
                setDueAt(
                  runnerId,
                  DateTime.formatIso(
                    DateTime.add(now, { minutes: jobRetryMinutes })
                  )
                )
              )
            )
          )
        );
    }
  });

  const wake = Effect.fnUntraced(function* wake(jobId: string) {
    const [awake] = yield* database
      .select({ runnerId: backgroundJobs.workflowInstanceId })
      .from(backgroundJobs)
      .where(
        and(
          eq(backgroundJobs.jobId, jobId),
          isRunningOutsideWait,
          isNull(backgroundJobs.runnerDueAt)
        )
      );
    yield* parts.wakeOfJob(jobId);
    if (awake !== undefined) {
      yield* workflows.wake(awake.runnerId);
    }
  });

  return { startDueRunners, wake };
};
