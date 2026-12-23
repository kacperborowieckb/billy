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
import { hasLiveSubject } from "./job-subject-state.ts";
import {
  hasDueRunner,
  isWaitingJob,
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

export const endOpenWait = Effect.fnUntraced(function* endOpenWait(
  database: Database,
  jobId: string,
  by: WaitEnd
) {
  const [row] = yield* database
    .select()
    .from(backgroundJobs)
    .where(and(eq(backgroundJobs.jobId, jobId), isWaitingJob));
  if (row === undefined || row.wait === null) {
    return false;
  }
  const at = DateTime.formatIso(yield* DateTime.now);
  const runnerNumber = row.runnerNumber + 1;
  yield* database
    .update(backgroundJobs)
    .set({
      wait: { ...row.wait, ended: { by, at } },
      waitsForPlace: true,
      workflowInstanceId: runnerIdOf(jobId, runnerNumber),
      runnerNumber,
      runnerDueAt: at,
    })
    .where(eq(backgroundJobs.jobId, jobId));
  return true;
});

const waitingJobsIn = (database: Database) =>
  database
    .select()
    .from(backgroundJobs)
    .where(isWaitingJob)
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

interface WakeConditions {
  readonly now: DateTime.Utc;
  readonly isOwnWorkPaused: boolean;
}

const wakeOfWaitAt = Effect.fnUntraced(function* wakeOfWaitAt(
  database: Database,
  job: WaitingJob,
  { now, isOwnWorkPaused }: WakeConditions
) {
  if (!(yield* hasLiveSubject(database, job))) {
    return Option.some(now);
  }
  if (isOwnWorkPaused && isOriginOfOwnJob(job.origin)) {
    return Option.none<DateTime.Utc>();
  }
  return (yield* firesOfWait(database, job.wait)).length > 0
    ? Option.some(now)
    : DateTime.make(job.wait.until);
});

export const jobWaitAlarmsAt = Effect.fnUntraced(function* jobWaitAlarmsAt(
  database: Database
) {
  const conditions = {
    now: yield* DateTime.now,
    isOwnWorkPaused: yield* isOwnWorkPausedIn(database),
  };
  const wakes = yield* Effect.forEach(yield* waitingJobsIn(database), (job) =>
    wakeOfWaitAt(database, job, conditions)
  );
  const runners = yield* database
    .select({ runnerDueAt: backgroundJobs.runnerDueAt })
    .from(backgroundJobs)
    .where(hasDueRunner);
  return [
    ...wakes,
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
  takesFire: (fire: FireOfOwnWatch) => takesFireIn(database, fire),
  firesOf: (wait: JobWait) => firesOfWait(database, wait),
  end: (jobId: string, by: WaitEnd) =>
    database.transaction(() => endOpenWait(database, jobId, by)),
});
