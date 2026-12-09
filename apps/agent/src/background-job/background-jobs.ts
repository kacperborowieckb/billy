import { and, eq, isNull, ne } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option, Schema } from "effect";

import { mergedSourceConnections } from "../approval/source-connections.ts";
import { Files } from "../file/files.ts";
import { leastTrusted } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  backgroundJobMessages,
  backgroundJobs,
} from "./background-job-schema.ts";
import type {
  JobMessageKind,
  JobOrigin,
  JobStatus,
} from "./background-job-values.ts";
import { instanceDeleteDueAt } from "./job-alarm.ts";
import {
  resultFileNameOf,
  resultFileSourceEventIdOf,
} from "./job-result-file.ts";
import { decodeStartContext, encodeStartContext } from "./job-start-context.ts";
import type { JobStartContext } from "./job-start-context.ts";
import { JobWorkflows } from "./job-workflows.ts";
import { runningJobQueriesOf } from "./running-jobs.ts";
import { TooManyRunningJobs } from "./too-many-running-jobs.ts";

const ConnectionsJson = Schema.fromJsonString(Schema.Array(Schema.String));
const encodeConnections = Schema.encodeSync(ConnectionsJson);
const decodeConnections = Schema.decodeUnknownSync(ConnectionsJson);

export interface JobTrust {
  readonly trustLevel: TrustLevel;
  readonly sourceConnections: readonly string[];
  readonly gotUntrustedFileText: boolean;
}

export interface BackgroundJob {
  readonly jobId: string;
  readonly origin: JobOrigin;
  readonly status: JobStatus;
  readonly workflowInstanceId: string;
  readonly startEventId: string;
  readonly startContext: Option.Option<JobStartContext>;
  readonly trust: JobTrust;
  readonly notepad: string | null;
  readonly stepsDone: number;
}

export interface JobStart {
  readonly maxRunningJobs: number;
  readonly origin: JobOrigin;
  readonly startEventId: string;
  readonly context: JobStartContext;
  readonly trust: JobTrust;
}

export interface JobMessage {
  readonly kind: JobMessageKind;
  readonly text: string;
  readonly approvalsEventId?: string;
}

export interface JobContinuation {
  readonly notepad: string;
  readonly cards: JobMessage | undefined;
}

interface QueuedJobMessage extends JobMessage {
  readonly trustLevel: TrustLevel;
  readonly fileId?: string | null;
}

type JobRow = typeof backgroundJobs.$inferSelect;

const jobOfRow = (row: JobRow): BackgroundJob => ({
  jobId: row.jobId,
  origin: row.origin,
  status: row.status,
  workflowInstanceId: row.workflowInstanceId,
  startEventId: row.startEventId,
  startContext: Option.fromNullishOr(row.startContext).pipe(
    Option.map(decodeStartContext)
  ),
  trust: {
    trustLevel: row.trustLevel,
    sourceConnections: decodeConnections(row.sourceConnections),
    gotUntrustedFileText: row.gotUntrustedFileText,
  },
  notepad: row.notepad,
  stepsDone: row.stepsDone,
});

export const raisedTrust = (stored: JobTrust, read: JobTrust): JobTrust => ({
  trustLevel: leastTrusted([stored.trustLevel, read.trustLevel]),
  sourceConnections: mergedSourceConnections([
    stored.sourceConnections,
    read.sourceConnections,
  ]),
  gotUntrustedFileText:
    stored.gotUntrustedFileText || read.gotUntrustedFileText,
});

const endedContent = { startContext: null, notepad: null } as const;

const atStep = (jobId: string, stepNumber: number) =>
  and(
    eq(backgroundJobs.jobId, jobId),
    eq(backgroundJobs.status, "running"),
    eq(backgroundJobs.stepsDone, stepNumber - 1)
  );

const makeBackgroundJobs = (ownerId: OwnerId) =>
  Effect.gen(function* makeBackgroundJobsEffect() {
    const { database } = yield* AgentStorage;
    const workflows = yield* JobWorkflows;
    const files = yield* Files;
    const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));

    const runningJobs = runningJobQueriesOf(database, ownerId);

    const insertWithinLimit = Effect.fnUntraced(function* insertWithinLimit(
      jobId: string,
      { maxRunningJobs, origin, startEventId, context, trust }: JobStart
    ) {
      if ((yield* runningJobs.count) >= maxRunningJobs) {
        return yield* new TooManyRunningJobs({ maxRunningJobs });
      }
      yield* database.insert(backgroundJobs).values({
        jobId,
        ownerId,
        origin,
        status: "running",
        workflowInstanceId: jobId,
        startEventId,
        startContext: encodeStartContext(context),
        trustLevel: trust.trustLevel,
        sourceConnections: encodeConnections(trust.sourceConnections),
        gotUntrustedFileText: trust.gotUntrustedFileText,
        notepad: null,
        stepsDone: 0,
        startedAt: yield* nowIso,
      });
    });

    const start = Effect.fnUntraced(function* start(request: JobStart) {
      const jobId = crypto.randomUUID();
      yield* database.transaction(() => insertWithinLimit(jobId, request));
      yield* workflows
        .start({ ownerId, jobId })
        .pipe(
          Effect.tapError(() =>
            database
              .delete(backgroundJobs)
              .where(eq(backgroundJobs.jobId, jobId))
          )
        );
      return jobId;
    });

    const byId = (jobId: string) =>
      database
        .select()
        .from(backgroundJobs)
        .where(eq(backgroundJobs.jobId, jobId))
        .pipe(
          Effect.map((rows) =>
            Option.fromNullishOr(rows.at(0)).pipe(Option.map(jobOfRow))
          )
        );

    const isRunning = (jobId: string) =>
      byId(jobId).pipe(
        Effect.map(Option.exists(({ status }) => status === "running"))
      );

    const wake = Effect.fnUntraced(function* wake(jobId: string) {
      const job = yield* byId(jobId);
      if (Option.isNone(job) || job.value.status !== "running") {
        return;
      }
      yield* workflows.wake(job.value.workflowInstanceId);
    });

    const raiseTrust = (jobId: string, read: JobTrust) =>
      database.transaction(() =>
        Effect.gen(function* raiseTrustEffect() {
          const job = yield* byId(jobId);
          if (Option.isNone(job)) {
            return;
          }
          const raised = raisedTrust(job.value.trust, read);
          yield* database
            .update(backgroundJobs)
            .set({
              trustLevel: raised.trustLevel,
              sourceConnections: encodeConnections(raised.sourceConnections),
              gotUntrustedFileText: raised.gotUntrustedFileText,
            })
            .where(eq(backgroundJobs.jobId, jobId));
        })
      );

    const insertMessage = Effect.fnUntraced(function* insertMessage(
      jobId: string,
      {
        kind,
        text,
        approvalsEventId,
        trustLevel,
        fileId = null,
      }: QueuedJobMessage
    ) {
      yield* database.insert(backgroundJobMessages).values({
        messageId: crypto.randomUUID(),
        jobId,
        kind,
        text,
        approvalsEventId: approvalsEventId ?? null,
        trustLevel,
        sendAt: yield* nowIso,
        state: "waiting",
        fileId,
      });
    });

    const recordContinued = (
      jobId: string,
      stepNumber: number,
      { notepad, cards }: JobContinuation
    ) =>
      database.transaction(() =>
        Effect.gen(function* recordContinuedEffect() {
          const [row] = yield* database
            .update(backgroundJobs)
            .set({ notepad, stepsDone: stepNumber })
            .where(atStep(jobId, stepNumber))
            .returning();
          if (row === undefined) {
            return false;
          }
          if (cards !== undefined) {
            yield* insertMessage(jobId, {
              ...cards,
              trustLevel: row.trustLevel,
            });
          }
          return true;
        })
      );

    const recordFinished = (
      jobId: string,
      stepNumber: number,
      message: JobMessage
    ) =>
      database.transaction(() =>
        Effect.gen(function* recordFinishedEffect() {
          const startContext = Option.flatMap(
            yield* byId(jobId),
            (job) => job.startContext
          );
          const ended = yield* database
            .update(backgroundJobs)
            .set({
              ...endedContent,
              status: "done",
              stepsDone: stepNumber,
              endedAt: yield* nowIso,
            })
            .where(atStep(jobId, stepNumber))
            .returning();
          const [row] = ended;
          if (row === undefined) {
            return false;
          }
          const resultFile = yield* files.keepJobText({
            jobId,
            sourceEventId: resultFileSourceEventIdOf(jobId),
            name: resultFileNameOf(startContext),
            text: message.text,
            trustLevel: row.trustLevel,
          });
          yield* insertMessage(jobId, {
            ...message,
            trustLevel: row.trustLevel,
            fileId: resultFile.fileId,
          });
          return true;
        })
      );

    const recordFailed = (
      jobId: string,
      messageOf: (job: BackgroundJob) => JobMessage
    ) =>
      database.transaction(() =>
        Effect.gen(function* recordFailedEffect() {
          const job = yield* byId(jobId);
          if (Option.isNone(job) || job.value.status !== "running") {
            return false;
          }
          const message = messageOf(job.value);
          yield* database
            .update(backgroundJobs)
            .set({ ...endedContent, status: "failed", endedAt: yield* nowIso })
            .where(eq(backgroundJobs.jobId, jobId));
          yield* insertMessage(jobId, {
            ...message,
            trustLevel: job.value.trust.trustLevel,
          });
          return true;
        })
      );

    const endedWithInstance = database
      .select({
        jobId: backgroundJobs.jobId,
        workflowInstanceId: backgroundJobs.workflowInstanceId,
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

    const deleteEndedInstances = Effect.fnUntraced(
      function* deleteEndedInstances(delayMillis: number) {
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
        for (const { jobId, workflowInstanceId } of due) {
          const deleted = yield* workflows
            .deleteInstance(workflowInstanceId)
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
            yield* database
              .update(backgroundJobs)
              .set({ instanceDeletedAt: yield* nowIso })
              .where(eq(backgroundJobs.jobId, jobId));
          }
        }
      }
    );

    const markForgotten = (forgetId: string) =>
      database
        .update(backgroundJobs)
        .set({ ...endedContent, status: "forgotten", forgetId })
        .where(isNull(backgroundJobs.forgetId))
        .returning({
          jobId: backgroundJobs.jobId,
          stepsDone: backgroundJobs.stepsDone,
        });

    const deleteForgotten = Effect.fnUntraced(function* deleteForgotten(
      forgetId: string
    ) {
      const forgotten = yield* database
        .select({
          jobId: backgroundJobs.jobId,
          workflowInstanceId: backgroundJobs.workflowInstanceId,
        })
        .from(backgroundJobs)
        .where(eq(backgroundJobs.forgetId, forgetId));
      for (const { jobId, workflowInstanceId } of forgotten) {
        yield* workflows.deleteInstance(workflowInstanceId);
        yield* database
          .delete(backgroundJobMessages)
          .where(eq(backgroundJobMessages.jobId, jobId));
        yield* files.deleteOfJob(jobId);
        yield* database
          .delete(backgroundJobs)
          .where(eq(backgroundJobs.jobId, jobId));
      }
    });

    return {
      start,
      byId,
      isRunning,
      running: runningJobs.running,
      startedBy: runningJobs.startedBy,
      markStopped: runningJobs.markStopped,
      wakeInstance: workflows.wake,
      wake,
      raiseTrust,
      recordContinued,
      recordFinished,
      recordFailed,
      endedWithInstance,
      deleteEndedInstances,
      markForgotten,
      deleteForgotten,
    };
  });

export class BackgroundJobs extends Context.Service<
  BackgroundJobs,
  Effect.Success<ReturnType<typeof makeBackgroundJobs>>
>()("BackgroundJobs") {
  static readonly layer = (ownerId: OwnerId) =>
    Layer.effect(BackgroundJobs, makeBackgroundJobs(ownerId));
}
