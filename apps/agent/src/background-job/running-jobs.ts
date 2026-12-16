import { and, asc, count, eq, inArray } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { pendingApprovals } from "../approval/pending-approvals-schema.ts";
import type { OwnerId } from "../owner-id.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  backgroundJobMessages,
  backgroundJobs,
} from "./background-job-schema.ts";
import type { JobOrigin } from "./background-job-values.ts";
import { endedContent } from "./job-rows.ts";
import { decodeStartContext } from "./job-start-context.ts";
import { jobTurnEventIdsUpTo } from "./job-turn-event-id.ts";

type Database = AgentStorage["Service"]["database"];

export interface RunningJob {
  readonly jobId: string;
  readonly origin: JobOrigin;
  readonly goal: string;
  readonly startedAt: string;
  readonly stepsDone: number;
  readonly waitsForOwner: boolean;
}

const openCardStates = ["draft", "pending", "approved"] as const;

const goalOf = (startContext: string | null) =>
  startContext === null ? "" : decodeStartContext(startContext).goal;

export const runningJobQueriesOf = (database: Database, ownerId: OwnerId) => {
  const isRunningJob = and(
    eq(backgroundJobs.ownerId, ownerId),
    eq(backgroundJobs.status, "running")
  );

  const countAskedByOwner = database
    .select({ running: count() })
    .from(backgroundJobs)
    .where(and(isRunningJob, eq(backgroundJobs.origin, "owner_message")))
    .pipe(Effect.map(([counted]) => counted?.running ?? 0));

  const hasOpenCards = (jobId: string, stepsDone: number) =>
    stepsDone === 0
      ? Effect.succeed(false)
      : database
          .select({ id: pendingApprovals.pendingApprovalId })
          .from(pendingApprovals)
          .where(
            and(
              inArray(
                pendingApprovals.turnEventId,
                jobTurnEventIdsUpTo(jobId, stepsDone)
              ),
              inArray(pendingApprovals.state, [...openCardStates])
            )
          )
          .limit(1)
          .pipe(Effect.map((rows) => rows.length > 0));

  const running = database
    .select()
    .from(backgroundJobs)
    .where(isRunningJob)
    .orderBy(asc(backgroundJobs.startedAt))
    .pipe(
      Effect.flatMap((rows) =>
        Effect.forEach(rows, (row) =>
          hasOpenCards(row.jobId, row.stepsDone).pipe(
            Effect.map((waitsForOwner): RunningJob => ({
              jobId: row.jobId,
              origin: row.origin,
              goal: goalOf(row.startContext),
              startedAt: row.startedAt,
              stepsDone: row.stepsDone,
              waitsForOwner,
            }))
          )
        )
      )
    );

  const startedBy = (startEventId: string) =>
    database
      .select({ jobId: backgroundJobs.jobId })
      .from(backgroundJobs)
      .where(
        and(
          eq(backgroundJobs.startEventId, startEventId),
          eq(backgroundJobs.status, "running")
        )
      )
      .pipe(Effect.map((rows) => rows.map(({ jobId }) => jobId)));

  const markStopped = Effect.fnUntraced(function* markStopped(jobId: string) {
    const endedAt = DateTime.formatIso(yield* DateTime.now);
    const stopped = yield* database
      .update(backgroundJobs)
      .set({ ...endedContent, status: "stopped", endedAt })
      .where(
        and(
          eq(backgroundJobs.jobId, jobId),
          eq(backgroundJobs.status, "running")
        )
      )
      .returning({
        jobId: backgroundJobs.jobId,
        workflowInstanceId: backgroundJobs.workflowInstanceId,
        stepsDone: backgroundJobs.stepsDone,
      });
    if (stopped.length > 0) {
      yield* database
        .delete(backgroundJobMessages)
        .where(eq(backgroundJobMessages.jobId, jobId));
    }
    return Option.fromNullishOr(stopped[0]);
  });

  return { countAskedByOwner, running, startedBy, markStopped };
};
