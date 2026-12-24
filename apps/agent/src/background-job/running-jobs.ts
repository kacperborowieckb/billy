import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { pendingApprovals } from "../approval/pending-approvals-schema.ts";
import type { OwnerId } from "../owner-id.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  backgroundJobMessages,
  backgroundJobs,
} from "./background-job-schema.ts";
import type { JobOrigin, JobStatus } from "./background-job-values.ts";
import { endedContent } from "./job-rows.ts";
import { decodeStartContext } from "./job-start-context.ts";
import { jobTurnEventIdsUpTo } from "./job-turn-event-id.ts";
import { isOpenWait, isResting } from "./job-wait.ts";
import type { JobWait } from "./job-wait.ts";

type Database = AgentStorage["Service"]["database"];

export interface RunningJob {
  readonly jobId: string;
  readonly origin: JobOrigin;
  readonly updatesPage: boolean;
  readonly goal: string;
  readonly startedAt: string;
  readonly stepsDone: number;
  readonly waitsForOwner: boolean;
  readonly asksToKeepGoing: boolean;
  readonly waitsForPlace: boolean;
  readonly openWait: JobWait | undefined;
  readonly waitsForBudgetUntil: string | undefined;
}

const endedJobStatuses = [
  "done",
  "failed",
  "stopped",
] as const satisfies readonly JobStatus[];

type EndedJobStatus = (typeof endedJobStatuses)[number];

const isEndedJobStatus = (status: JobStatus): status is EndedJobStatus =>
  endedJobStatuses.some((ended) => ended === status);

export interface EndedJob {
  readonly jobId: string;
  readonly status: EndedJobStatus;
  readonly endedAt: string;
  readonly messageWaits: boolean;
}

const openCardStates = ["draft", "pending", "approved"] as const;

const goalOf = (startContext: string | null) =>
  startContext === null ? "" : decodeStartContext(startContext).goal;

export const runningJobQueriesOf = (database: Database, ownerId: OwnerId) => {
  const isRunningJob = and(
    eq(backgroundJobs.ownerId, ownerId),
    eq(backgroundJobs.status, "running")
  );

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
              updatesPage:
                row.origin === "owner_message" && row.subjectId !== null,
              goal: goalOf(row.startContext),
              startedAt: row.startedAt,
              stepsDone: row.stepsDone,
              waitsForOwner,
              asksToKeepGoing: row.asksToKeepGoing,
              waitsForPlace: row.waitsForPlace,
              openWait: isOpenWait(row.wait) ? row.wait : undefined,
              waitsForBudgetUntil: row.budgetWaitUntil ?? undefined,
            }))
          )
        )
      )
    );

  const hasWaitingMessage = (jobId: string) =>
    database
      .select({ messageId: backgroundJobMessages.messageId })
      .from(backgroundJobMessages)
      .where(
        and(
          eq(backgroundJobMessages.jobId, jobId),
          inArray(backgroundJobMessages.kind, ["result", "failure"])
        )
      )
      .limit(1)
      .pipe(Effect.map((rows) => rows.length > 0));

  const lastEndedSince = Effect.fnUntraced(function* lastEndedSince(
    since: DateTime.Utc
  ) {
    const [row] = yield* database
      .select({
        jobId: backgroundJobs.jobId,
        status: backgroundJobs.status,
        endedAt: backgroundJobs.endedAt,
      })
      .from(backgroundJobs)
      .where(
        and(
          eq(backgroundJobs.ownerId, ownerId),
          eq(backgroundJobs.origin, "owner_message"),
          inArray(backgroundJobs.status, [...endedJobStatuses]),
          gte(backgroundJobs.endedAt, DateTime.formatIso(since))
        )
      )
      .orderBy(desc(backgroundJobs.endedAt))
      .limit(1);
    if (
      row === undefined ||
      row.endedAt === null ||
      !isEndedJobStatus(row.status)
    ) {
      return Option.none<EndedJob>();
    }
    return Option.some<EndedJob>({
      jobId: row.jobId,
      status: row.status,
      endedAt: row.endedAt,
      messageWaits: yield* hasWaitingMessage(row.jobId),
    });
  });

  const lastOfSubject = (subjectId: string) =>
    database
      .select({
        status: backgroundJobs.status,
        startedAt: backgroundJobs.startedAt,
      })
      .from(backgroundJobs)
      .where(eq(backgroundJobs.subjectId, subjectId))
      .orderBy(desc(backgroundJobs.startedAt))
      .limit(1)
      .pipe(Effect.map(([job]) => Option.fromUndefinedOr(job)));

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
        runnerId: backgroundJobs.workflowInstanceId,
        runnerDueAt: backgroundJobs.runnerDueAt,
        wait: backgroundJobs.wait,
        budgetWaitUntil: backgroundJobs.budgetWaitUntil,
        stepsDone: backgroundJobs.stepsDone,
      });
    if (stopped.length > 0) {
      yield* database
        .delete(backgroundJobMessages)
        .where(eq(backgroundJobMessages.jobId, jobId));
    }
    return Option.fromNullishOr(stopped[0]).pipe(
      Option.map(
        ({ runnerId, runnerDueAt, wait, budgetWaitUntil, ...job }) => ({
          ...job,
          runnerId:
            isResting({ wait, budgetWaitUntil }) || runnerDueAt !== null
              ? undefined
              : runnerId,
        })
      )
    );
  });

  return {
    running,
    lastEndedSince,
    lastOfSubject,
    startedBy,
    markStopped,
  };
};
