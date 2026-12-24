import { and, asc, eq, gt, lte, or } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";

import { isOwnWorkPausedIn } from "../own-work/own-work-state.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { storedFireOf } from "../trigger/trigger-rows.ts";
import { triggerFires } from "../trigger/trigger-schema.ts";
import { jobOfRow } from "./background-job-row.ts";
import type { BackgroundJob } from "./background-job-row.ts";
import { backgroundJobs } from "./background-job-schema.ts";
import { isOriginOfOwnJob } from "./background-job-values.ts";
import { runnerIdOf } from "./job-runner-id.ts";
import { hasLiveSubject, jobsWithoutLiveGoalIn } from "./job-subject-state.ts";
import {
  hasDueRunner,
  isInOpenWait,
  isRunningOutsideWait,
  isWaitingForBudget,
  namesWatchInWait,
} from "./job-wait-conditions.ts";
import type { JobWait, WaitEnd } from "./job-wait.ts";

type Database = AgentStorage["Service"]["database"];

export interface NewWait {
  readonly until: string;
  readonly triggerId?: string | undefined;
  readonly steeringRead: number;
}

export const beganWait = (
  {
    wait,
    startedAt,
  }: Pick<typeof backgroundJobs.$inferSelect, "startedAt" | "wait">,
  afterStep: number,
  { until, triggerId }: NewWait
): JobWait => ({
  afterStep,
  until,
  firesSince: wait?.ended?.at ?? startedAt,
  ...(triggerId === undefined ? {} : { triggerId }),
});

export const firesOfWait = Effect.fnUntraced(function* firesOfWait(
  database: Database,
  { triggerId, firesSince, ended }: JobWait
) {
  if (triggerId === undefined) {
    return [];
  }
  const rows = yield* database
    .select()
    .from(triggerFires)
    .where(
      and(
        eq(triggerFires.triggerId, triggerId),
        gt(triggerFires.firedAt, firesSince),
        ended === undefined ? undefined : lte(triggerFires.firedAt, ended.at)
      )
    )
    .orderBy(asc(triggerFires.firedAt), asc(triggerFires.fireId));
  return rows.map(storedFireOf);
});

const newRunnerOf = (
  {
    jobId,
    runnerNumber,
  }: Pick<typeof backgroundJobs.$inferSelect, "jobId" | "runnerNumber">,
  dueAt: string
) => ({
  waitsForPlace: true,
  workflowInstanceId: runnerIdOf(jobId, runnerNumber + 1),
  runnerNumber: runnerNumber + 1,
  runnerDueAt: dueAt,
});

export const endOpenWait = Effect.fnUntraced(function* endOpenWait(
  database: Database,
  jobId: string,
  by: WaitEnd
) {
  const [row] = yield* database
    .select()
    .from(backgroundJobs)
    .where(and(eq(backgroundJobs.jobId, jobId), isInOpenWait));
  if (row === undefined || row.wait === null) {
    return false;
  }
  const at = DateTime.formatIso(yield* DateTime.now);
  yield* database
    .update(backgroundJobs)
    .set({
      ...newRunnerOf(row, at),
      wait: { ...row.wait, ended: { by, at } },
    })
    .where(eq(backgroundJobs.jobId, jobId));
  return true;
});

const beginBudgetWait = (database: Database, jobId: string, until: string) =>
  database
    .update(backgroundJobs)
    .set({ budgetWaitUntil: until })
    .where(and(eq(backgroundJobs.jobId, jobId), isRunningOutsideWait))
    .pipe(Effect.asVoid);

const endBudgetWait = Effect.fnUntraced(function* endBudgetWait(
  database: Database,
  jobId: string
) {
  const [row] = yield* database
    .select()
    .from(backgroundJobs)
    .where(and(eq(backgroundJobs.jobId, jobId), isWaitingForBudget));
  if (row === undefined) {
    return;
  }
  yield* database
    .update(backgroundJobs)
    .set({
      ...newRunnerOf(row, DateTime.formatIso(yield* DateTime.now)),
      budgetWaitUntil: null,
    })
    .where(eq(backgroundJobs.jobId, jobId));
});

const waitingJobsIn = (database: Database) =>
  database
    .select()
    .from(backgroundJobs)
    .where(isInOpenWait)
    .orderBy(asc(backgroundJobs.startedAt), asc(backgroundJobs.jobId))
    .pipe(
      Effect.map((rows) =>
        rows.flatMap((row) =>
          row.wait === null ? [] : [{ ...jobOfRow(row), wait: row.wait }]
        )
      )
    );

export type WaitingJob = Effect.Success<
  ReturnType<typeof waitingJobsIn>
>[number];

const waitingForBudgetIn = (database: Database) =>
  database
    .select()
    .from(backgroundJobs)
    .where(isWaitingForBudget)
    .orderBy(asc(backgroundJobs.startedAt), asc(backgroundJobs.jobId))
    .pipe(
      Effect.map((rows) =>
        rows.flatMap((row) =>
          row.budgetWaitUntil === null
            ? []
            : [{ ...jobOfRow(row), budgetWaitUntil: row.budgetWaitUntil }]
        )
      )
    );

export type JobWaitingForBudget = Effect.Success<
  ReturnType<typeof waitingForBudgetIn>
>[number];

interface WakeConditions {
  readonly now: DateTime.Utc;
  readonly isOwnWorkPaused: boolean;
}

interface RestingJob<Failure, Needs> {
  readonly job: BackgroundJob;
  readonly ownWakeAt: Effect.Effect<
    Option.Option<DateTime.Utc>,
    Failure,
    Needs
  >;
}

const wakeOfRestAt = Effect.fnUntraced(function* wakeOfRestAt<Failure, Needs>(
  database: Database,
  { now, isOwnWorkPaused }: WakeConditions,
  { job, ownWakeAt }: RestingJob<Failure, Needs>
) {
  if (!(yield* hasLiveSubject(database, job))) {
    return Option.some(now);
  }
  return isOwnWorkPaused && isOriginOfOwnJob(job.origin)
    ? Option.none<DateTime.Utc>()
    : yield* ownWakeAt;
});

const wakeOfWaitAt = (
  database: Database,
  { wait }: WaitingJob,
  { now }: WakeConditions
) =>
  firesOfWait(database, wait).pipe(
    Effect.map((fires) =>
      fires.length > 0 ? Option.some(now) : DateTime.make(wait.until)
    )
  );

export const jobWaitAlarmsAt = Effect.fnUntraced(function* jobWaitAlarmsAt(
  database: Database
) {
  const conditions = {
    now: yield* DateTime.now,
    isOwnWorkPaused: yield* isOwnWorkPausedIn(database),
  };
  const wakes = yield* Effect.forEach(yield* waitingJobsIn(database), (job) =>
    wakeOfRestAt(database, conditions, {
      job,
      ownWakeAt: wakeOfWaitAt(database, job, conditions),
    })
  );
  const budgetWakes = yield* Effect.forEach(
    yield* waitingForBudgetIn(database),
    (job) =>
      wakeOfRestAt(database, conditions, {
        job,
        ownWakeAt: Effect.succeed(DateTime.make(job.budgetWaitUntil)),
      })
  );
  const hasGoalJobToStop = (yield* jobsWithoutLiveGoalIn(database)).length > 0;
  const runners = yield* database
    .select({ runnerDueAt: backgroundJobs.runnerDueAt })
    .from(backgroundJobs)
    .where(hasDueRunner);
  return [
    ...wakes,
    ...budgetWakes,
    ...(hasGoalJobToStop ? [Option.some(conditions.now)] : []),
    ...runners.map(({ runnerDueAt }) =>
      Option.fromNullishOr(runnerDueAt).pipe(Option.flatMap(DateTime.make))
    ),
  ];
});

export interface FireOfOwnWatch {
  readonly triggerId: string;
  readonly offeredByJobId: string;
  readonly firedAt: string;
}

const takesFireAt = (
  { status, wait }: Pick<BackgroundJob, "status" | "wait">,
  firedAt: string
) => {
  if (wait === null || firedAt <= wait.firesSince) {
    return false;
  }
  return wait.ended === undefined
    ? status === "running"
    : wait.ended.by === "fire" && firedAt <= wait.ended.at;
};

const takesFireIn = (
  database: Database,
  { triggerId, offeredByJobId, firedAt }: FireOfOwnWatch
) =>
  database
    .select()
    .from(backgroundJobs)
    .where(
      and(
        namesWatchInWait(triggerId),
        or(
          eq(backgroundJobs.subjectId, triggerId),
          eq(backgroundJobs.jobId, offeredByJobId)
        )
      )
    )
    .pipe(Effect.map((rows) => rows.some((row) => takesFireAt(row, firedAt))));

export const jobWaitsOf = (database: Database) => ({
  waiting: waitingJobsIn(database),
  waitingForBudget: waitingForBudgetIn(database),
  waitForBudget: (jobId: string, until: string) =>
    beginBudgetWait(database, jobId, until),
  endBudgetWait: (jobId: string) =>
    database.transaction(() => endBudgetWait(database, jobId)),
  takesFire: (fire: FireOfOwnWatch) => takesFireIn(database, fire),
  firesOf: (wait: JobWait) => firesOfWait(database, wait),
  end: (jobId: string, by: WaitEnd) =>
    database.transaction(() => endOpenWait(database, jobId, by)),
});
