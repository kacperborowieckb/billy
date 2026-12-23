import { and, eq, isNull, ne } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import { Files } from "../file/files.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { encodeConnections, jobOfRow } from "./background-job-row.ts";
import type { BackgroundJob } from "./background-job-row.ts";
import {
  backgroundJobMessages,
  backgroundJobs,
} from "./background-job-schema.ts";
import type { JobMessageKind } from "./background-job-values.ts";
import { InstanceDeleteRetry } from "./instance-delete-retry.ts";
import { instanceDeleteDueAt } from "./job-alarm.ts";
import { jobAllowanceQueriesOf } from "./job-allowances.ts";
import { jobPlacesOf } from "./job-places.ts";
import type { JobPlace } from "./job-places.ts";
import {
  resultFileNameOf,
  resultFileSourceEventIdOf,
} from "./job-result-file.ts";
import { atStep, endedContent } from "./job-rows.ts";
import { encodeStartContext } from "./job-start-context.ts";
import type { JobStartContext } from "./job-start-context.ts";
import { jobSteeringStore } from "./job-steering.ts";
import { raisedTrust } from "./job-trust.ts";
import type { JobTrust } from "./job-trust.ts";
import { deleteUnaskedChangesOf } from "./job-unasked-changes.ts";
import { JobWorkflows } from "./job-workflows.ts";
import { runningJobQueriesOf } from "./running-jobs.ts";

export type { BackgroundJob };

export interface JobStart {
  readonly place: JobPlace;
  readonly startEventId: string;
  readonly askedInEventId?: string | undefined;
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

export interface QueuedJobMessage extends JobMessage {
  readonly trustLevel: TrustLevel;
  readonly fileId?: string | null;
}

const makeBackgroundJobs = (ownerId: OwnerId) =>
  Effect.gen(function* makeBackgroundJobsEffect() {
    const { database } = yield* AgentStorage;
    const workflows = yield* JobWorkflows;
    const files = yield* Files;
    const deleteRetry = yield* InstanceDeleteRetry;
    const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));
    const steering = jobSteeringStore(database);

    const runningJobs = runningJobQueriesOf(database, ownerId);
    const places = jobPlacesOf(database);

    const insertInPlace = Effect.fnUntraced(function* insertInPlace(
      jobId: string,
      { place, startEventId, askedInEventId, context, trust }: JobStart
    ) {
      yield* database.insert(backgroundJobs).values({
        ...(yield* places.take(place)),
        jobId,
        ownerId,
        status: "running",
        workflowInstanceId: jobId,
        startEventId,
        askedInEventId: askedInEventId ?? null,
        startContext: encodeStartContext(context),
        trustLevel: trust.trustLevel,
        sourceConnections: encodeConnections(trust.sourceConnections),
        ownAccountsRead: encodeConnections(trust.ownAccountsRead),
        gotUntrustedFileText: trust.gotUntrustedFileText,
        mayHoldPrivateText: trust.mayHoldPrivateText,
        notepad: null,
        stepsDone: 0,
        startedAt: yield* nowIso,
      });
    });

    const start = Effect.fnUntraced(function* start(request: JobStart) {
      const jobId = crypto.randomUUID();
      yield* database.transaction(() => insertInPlace(jobId, request));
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

    const beginOnce = (jobId: string) =>
      workflows.startOnce({ ownerId, jobId });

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
              ownAccountsRead: encodeConnections(raised.ownAccountsRead),
              gotUntrustedFileText: raised.gotUntrustedFileText,
              mayHoldPrivateText: raised.mayHoldPrivateText,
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
          yield* steering.deleteOfJob(jobId);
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
          yield* steering.deleteOfJob(jobId);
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
        let failed = false;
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
            yield* deleteUnaskedChangesOf(database, jobId);
            yield* database
              .update(backgroundJobs)
              .set({ instanceDeletedAt: yield* nowIso })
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
        yield* steering.deleteOfJob(jobId);
        yield* files.deleteOfJob(jobId);
        yield* deleteUnaskedChangesOf(database, jobId);
        yield* database
          .delete(backgroundJobs)
          .where(eq(backgroundJobs.jobId, jobId));
      }
    });

    return {
      start,
      byId,
      isRunning,
      beginOnce,
      ofStartEvent: places.ofStartEvent,
      giveFreePlaces: places.giveFree,
      running: runningJobs.running,
      lastEndedSince: runningJobs.lastEndedSince,
      startedBy: runningJobs.startedBy,
      markStopped: runningJobs.markStopped,
      wakeInstance: workflows.wake,
      wake,
      steering,
      raiseTrust,
      recordContinued,
      recordFinished,
      recordFailed,
      ...jobAllowanceQueriesOf(database, insertMessage),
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
