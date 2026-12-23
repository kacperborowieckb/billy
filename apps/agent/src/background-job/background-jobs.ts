import { eq, isNull } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Files } from "../file/files.ts";
import { deletePartsOf, jobPartsOf } from "../job-part/job-parts.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import type { TrustLevel } from "../notes/note.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { mergedRecordIds } from "../work-log/records-read.ts";
import { encodeConnections, jobOfRow } from "./background-job-row.ts";
import type { BackgroundJob } from "./background-job-row.ts";
import {
  backgroundJobMessages,
  backgroundJobs,
} from "./background-job-schema.ts";
import type { JobMessageKind } from "./background-job-values.ts";
import { endedJobInstancesOf } from "./ended-job-instances.ts";
import { InstanceDeleteRetry } from "./instance-delete-retry.ts";
import { jobAllowanceQueriesOf } from "./job-allowances.ts";
import { jobPlacesOf } from "./job-places.ts";
import type { JobPlace } from "./job-places.ts";
import {
  resultFileNameOf,
  resultFileSourceEventIdOf,
} from "./job-result-file.ts";
import { atStep, endedContent } from "./job-rows.ts";
import { everyInstanceIdOf, runnerIdOf } from "./job-runner-id.ts";
import { jobRunnersOf } from "./job-runners.ts";
import { encodeStartContext } from "./job-start-context.ts";
import type { JobStartContext } from "./job-start-context.ts";
import { jobSteeringStore } from "./job-steering.ts";
import { raisedTrust } from "./job-trust.ts";
import type { JobTrust } from "./job-trust.ts";
import { deleteUnaskedChangesOf } from "./job-unasked-changes.ts";
import { beganWait, endOpenWait, jobWaitsOf } from "./job-waits.ts";
import type { NewWait } from "./job-waits.ts";
import { runEndOfJob } from "./job-work-log.ts";
import { JobWorkflows } from "./job-workflows.ts";
import { runningJobQueriesOf } from "./running-jobs.ts";

export type { BackgroundJob };

export interface JobStart {
  readonly place: JobPlace;
  readonly startEventId: string;
  readonly askedInEventId?: string | undefined;
  readonly context: JobStartContext;
  readonly trust: JobTrust;
  readonly recordIds: readonly string[];
}

export interface JobMessage {
  readonly kind: JobMessageKind;
  readonly text: string;
  readonly approvalsEventId?: string;
}

export interface JobContinuation {
  readonly notepad: string;
  readonly cards: JobMessage | undefined;
  readonly wait?: NewWait | undefined;
}

export interface QueuedJobMessage extends JobMessage {
  readonly trustLevel: TrustLevel;
  readonly fileId?: string | null;
}

const jobMessageIdOf = (jobId: string) =>
  `job-message:${jobId}:${crypto.randomUUID()}`;

const makeBackgroundJobs = (ownerId: OwnerId, behavior: () => BehaviorConfig) =>
  Effect.gen(function* makeBackgroundJobsEffect() {
    const { database } = yield* AgentStorage;
    const workflows = yield* JobWorkflows;
    const files = yield* Files;
    const deleteRetry = yield* InstanceDeleteRetry;
    const endRunOfJob = runEndOfJob(database, yield* UsageLedger, behavior);
    const nowIso = DateTime.now.pipe(Effect.map(DateTime.formatIso));
    const steering = jobSteeringStore(database);

    const runningJobs = runningJobQueriesOf(database, ownerId);
    const places = jobPlacesOf(database);
    const parts = jobPartsOf({ database, workflows, ownerId });
    const { startDueRunners, wake } = jobRunnersOf({
      database,
      workflows,
      ownerId,
      parts,
    });

    const insertInPlace = Effect.fnUntraced(function* insertInPlace(
      jobId: string,
      {
        place,
        startEventId,
        askedInEventId,
        context,
        trust,
        recordIds,
      }: JobStart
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
        knowsPrivateText: trust.knowsPrivateText,
        recordIds,
        notepad: null,
        stepsDone: 0,
        startedAt: yield* nowIso,
      });
    });

    const start = Effect.fnUntraced(function* start(request: JobStart) {
      const jobId = crypto.randomUUID();
      yield* database.transaction(() => insertInPlace(jobId, request));
      yield* workflows
        .start(runnerIdOf(jobId, 0), { ownerId, jobId })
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
      workflows.startOnce(runnerIdOf(jobId, 0), { ownerId, jobId });

    const raiseTrust = (
      jobId: string,
      read: JobTrust,
      recordIds: readonly string[] = []
    ) =>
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
              knowsPrivateText: raised.knowsPrivateText,
              recordIds: mergedRecordIds(job.value.recordIds, recordIds),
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
        messageId: jobMessageIdOf(jobId),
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
      { notepad, cards, wait }: JobContinuation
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
          if (wait !== undefined) {
            yield* database
              .update(backgroundJobs)
              .set({
                wait: beganWait(row, stepNumber, wait),
                recordIds: mergedRecordIds(
                  row.recordIds,
                  wait.triggerId === undefined ? [] : [wait.triggerId]
                ),
              })
              .where(eq(backgroundJobs.jobId, jobId));
            if ((yield* steering.ofJob(jobId)).length > wait.steeringRead) {
              yield* endOpenWait(database, jobId, "steering");
            }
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
          const job = yield* byId(jobId);
          const startContext = Option.flatMap(
            job,
            ({ startContext: stored }) => stored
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
          yield* deletePartsOf(database, [jobId]);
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
          if (Option.isSome(job)) {
            yield* endRunOfJob(job.value, "job_finished", message.text);
          }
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
          yield* deletePartsOf(database, [jobId]);
          yield* insertMessage(jobId, {
            ...message,
            trustLevel: job.value.trust.trustLevel,
          });
          yield* endRunOfJob(job.value, "failed");
          return true;
        })
      );

    const markStopped = (jobId: string) =>
      database.transaction(() =>
        Effect.gen(function* markStoppedEffect() {
          const job = yield* byId(jobId);
          const stopped = yield* runningJobs.markStopped(jobId);
          if (Option.isSome(stopped)) {
            yield* deletePartsOf(database, [jobId]);
          }
          if (Option.isSome(job) && Option.isSome(stopped)) {
            yield* endRunOfJob(job.value, "stopped");
          }
          return stopped;
        })
      );

    const { endedWithInstance, deleteEndedInstances } = endedJobInstancesOf({
      database,
      workflows,
      deleteRetry,
    });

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
            deletePartsOf(
              database,
              forgotten.map(({ jobId }) => jobId)
            )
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
      startDueRunners,
      waits: jobWaitsOf(database),
      ofStartEvent: places.ofStartEvent,
      giveFreePlaces: places.giveFree,
      running: runningJobs.running,
      lastEndedSince: runningJobs.lastEndedSince,
      startedBy: runningJobs.startedBy,
      markStopped,
      wakeInstance: workflows.wake,
      wake,
      steering,
      parts,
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
  static readonly layer = (ownerId: OwnerId, behavior: () => BehaviorConfig) =>
    Layer.effect(BackgroundJobs, makeBackgroundJobs(ownerId, behavior));
}
