import {
  and,
  asc,
  count,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { pendingApprovals } from "../approval/pending-approvals-schema.ts";
import {
  backgroundJobParts,
  backgroundJobs,
} from "../background-job/background-job-schema.ts";
import { jobRetryMinutes } from "../background-job/job-alarm.ts";
import { jobTurnEventIdsUpTo } from "../background-job/job-turn-event-id.ts";
import type { JobWorkflows } from "../background-job/job-workflows.ts";
import type { OwnerId } from "../owner-id.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { forgetSettledIn } from "../personal-agent/turn-progress.ts";
import { partEventIdOf, partRunnerIdOf } from "./part-ids.ts";
import type { PartRun } from "./part-ids.ts";
import type { PartResult } from "./part-result.ts";
import { startPartToolName } from "./part-values.ts";

type Database = AgentStorage["Service"]["database"];

export type JobPart = typeof backgroundJobParts.$inferSelect;

export interface PartStart {
  readonly jobId: string;
  readonly stepNumber: number;
  readonly toolCallId: string;
  readonly brief: string;
  readonly mostOpenParts: number;
}

export type PartStartOutcome = "Started" | "JobEnded" | "TooManyOpen";

interface JobPartServices {
  readonly database: Database;
  readonly workflows: JobWorkflows["Service"];
  readonly ownerId: OwnerId;
}

export const deletePartsOf = Effect.fnUntraced(function* deletePartsOf(
  database: Database,
  jobIds: readonly string[]
) {
  const deleted = yield* database
    .delete(backgroundJobParts)
    .where(inArray(backgroundJobParts.jobId, [...jobIds]))
    .returning({
      jobId: backgroundJobParts.jobId,
      partNumber: backgroundJobParts.partNumber,
    });
  yield* forgetSettledIn(database)(deleted.map(partEventIdOf));
});

const isPart = ({ jobId, partNumber }: PartRun) =>
  and(
    eq(backgroundJobParts.jobId, jobId),
    eq(backgroundJobParts.partNumber, partNumber)
  );

const isRunningPart = (part: PartRun) =>
  and(isPart(part), eq(backgroundJobParts.status, "running"));

export const jobPartsOf = ({
  database,
  workflows,
  ownerId,
}: JobPartServices) => {
  const ofJob = (jobId: string) =>
    database
      .select()
      .from(backgroundJobParts)
      .where(eq(backgroundJobParts.jobId, jobId))
      .orderBy(asc(backgroundJobParts.partNumber));

  const runningPart = (part: PartRun) =>
    database
      .select()
      .from(backgroundJobParts)
      .where(isRunningPart(part))
      .pipe(Effect.map(([row]) => Option.fromNullishOr(row)));

  const waitingCardCount = (jobId: string, stepsDone: number) =>
    database
      .select({ cards: count() })
      .from(pendingApprovals)
      .where(
        and(
          inArray(
            pendingApprovals.turnEventId,
            jobTurnEventIdsUpTo(jobId, stepsDone + 1)
          ),
          eq(pendingApprovals.toolName, startPartToolName),
          inArray(pendingApprovals.state, ["draft", "pending"])
        )
      )
      .pipe(Effect.map(([row]) => row?.cards ?? 0));

  const runningCount = (jobId: string) =>
    ofJob(jobId).pipe(
      Effect.map(
        (parts) => parts.filter(({ status }) => status === "running").length
      )
    );

  const stepsDoneOfRunning = (jobId: string) =>
    database
      .select({ stepsDone: backgroundJobs.stepsDone })
      .from(backgroundJobs)
      .where(
        and(
          eq(backgroundJobs.jobId, jobId),
          eq(backgroundJobs.status, "running")
        )
      )
      .pipe(Effect.map(([row]) => row?.stepsDone));

  const openCount = Effect.fnUntraced(function* openCount(jobId: string) {
    const stepsDone = (yield* stepsDoneOfRunning(jobId)) ?? 0;
    return (
      (yield* runningCount(jobId)) + (yield* waitingCardCount(jobId, stepsDone))
    );
  });

  const start = ({
    jobId,
    stepNumber,
    toolCallId,
    brief,
    mostOpenParts,
  }: PartStart) =>
    database.transaction(() =>
      Effect.gen(function* startEffect() {
        if ((yield* stepsDoneOfRunning(jobId)) === undefined) {
          return "JobEnded" satisfies PartStartOutcome;
        }
        const [started] = yield* database
          .select({ partNumber: backgroundJobParts.partNumber })
          .from(backgroundJobParts)
          .where(
            and(
              eq(backgroundJobParts.jobId, jobId),
              eq(backgroundJobParts.startedInStep, stepNumber),
              eq(backgroundJobParts.toolCallId, toolCallId)
            )
          );
        if (started !== undefined) {
          return "Started" satisfies PartStartOutcome;
        }
        if ((yield* openCount(jobId)) >= mostOpenParts) {
          return "TooManyOpen" satisfies PartStartOutcome;
        }
        const [numbered] = yield* database
          .update(backgroundJobs)
          .set({ lastPartNumber: sql`${backgroundJobs.lastPartNumber} + 1` })
          .where(eq(backgroundJobs.jobId, jobId))
          .returning({ partNumber: backgroundJobs.lastPartNumber });
        if (numbered === undefined) {
          return "JobEnded" satisfies PartStartOutcome;
        }
        yield* database.insert(backgroundJobParts).values({
          jobId,
          partNumber: numbered.partNumber,
          startedInStep: stepNumber,
          toolCallId,
          brief,
          status: "running",
          runnerDueAt: DateTime.formatIso(yield* DateTime.now),
        });
        return "Started" satisfies PartStartOutcome;
      })
    );

  const setRunnerDueAt = (part: PartRun, runnerDueAt: string | null) =>
    database
      .update(backgroundJobParts)
      .set({ runnerDueAt })
      .where(isPart(part));

  const startDue = Effect.gen(function* startDueEffect() {
    const now = yield* DateTime.now;
    const due = yield* database
      .select()
      .from(backgroundJobParts)
      .where(
        and(
          eq(backgroundJobParts.status, "running"),
          isNotNull(backgroundJobParts.runnerDueAt),
          lte(backgroundJobParts.runnerDueAt, DateTime.formatIso(now))
        )
      );
    for (const part of due) {
      const { jobId } = part;
      yield* workflows.startOnce(partRunnerIdOf(part), { ownerId, jobId }).pipe(
        Effect.andThen(setRunnerDueAt(part, null)),
        Effect.catchTag("JobWorkflowFailed", ({ cause }) =>
          Effect.logWarning("A Part was not started; code tries again", {
            jobId,
            cause,
          }).pipe(
            Effect.andThen(
              setRunnerDueAt(
                part,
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

  const wakeOfJob = Effect.fnUntraced(function* wakeOfJob(jobId: string) {
    const waiting = yield* database
      .select()
      .from(backgroundJobParts)
      .where(
        and(
          eq(backgroundJobParts.jobId, jobId),
          eq(backgroundJobParts.status, "running"),
          isNull(backgroundJobParts.runnerDueAt)
        )
      );
    yield* Effect.forEach(
      waiting,
      (part) =>
        workflows
          .wake(partRunnerIdOf(part))
          .pipe(
            Effect.catchTag("JobWorkflowFailed", ({ cause }) =>
              Effect.logWarning(
                "A Part was not woken; it looks again within an hour",
                { jobId, cause }
              )
            )
          ),
      { discard: true }
    );
  });

  const end = (
    part: PartRun,
    ended:
      | { readonly status: "done"; readonly result: PartResult }
      | { readonly status: "failed" }
  ) =>
    database
      .update(backgroundJobParts)
      .set(ended)
      .where(isRunningPart(part))
      .returning({ partNumber: backgroundJobParts.partNumber })
      .pipe(Effect.map((rows) => rows.length > 0));

  const reportTo = Effect.fnUntraced(function* reportTo(
    jobId: string,
    stepNumber: number
  ) {
    const reported = yield* database
      .update(backgroundJobParts)
      .set({ reportedInStep: stepNumber })
      .where(
        and(
          eq(backgroundJobParts.jobId, jobId),
          ne(backgroundJobParts.status, "running"),
          or(
            isNull(backgroundJobParts.reportedInStep),
            eq(backgroundJobParts.reportedInStep, stepNumber)
          )
        )
      )
      .returning();
    return reported.toSorted(
      (first, second) => first.partNumber - second.partNumber
    );
  });

  return {
    ofJob,
    runningPart,
    openCount,
    start,
    startDue,
    wakeOfJob,
    end,
    reportTo,
  };
};
