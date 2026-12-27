import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { EffectSQLiteDoDatabase } from "drizzle-orm/effect-sqlite-do";
import { DateTime, Effect } from "effect";

import {
  backgroundJobs,
  backgroundJobSteering,
} from "./background-job-schema.ts";
import { lastReadyFormOf } from "./job-forms.ts";
import type { JobForm, JobForms } from "./job-forms.ts";
import { endOpenWait } from "./job-waits.ts";

export interface JobSteering {
  readonly eventId: string;
  readonly text: string;
}

export interface WordsRead {
  readonly eventIds: readonly string[];
  readonly inStep: number;
}

export interface NewestWords {
  readonly text: string;
  readonly formWithoutThem?: number | undefined;
}

interface StoredWords extends JobSteering {
  readonly readInStep: number | null;
}

const wordsOfLastReadStep = (steering: readonly StoredWords[]) => {
  const lastStep = steering.at(-1)?.readInStep;
  return steering.filter(({ readInStep }) => readInStep === lastStep);
};

const wordsForTurn = (
  steering: readonly StoredWords[],
  forms: readonly JobForm[]
) => {
  const lastForm = lastReadyFormOf(forms);
  const notInForm = steering.filter(
    ({ readInStep }) =>
      readInStep === null || readInStep > (lastForm?.preparedInStep ?? 0)
  );
  const newest =
    notInForm.length === 0 ? wordsOfLastReadStep(steering) : notInForm;
  return {
    newest: {
      text: newest.map(({ text }) => text).join("\n"),
      formWithoutThem:
        notInForm.length === 0 ? undefined : lastForm?.formNumber,
    } satisfies NewestWords,
    texts: steering.map(({ text }) => text),
    eventIds: steering.map(({ eventId }) => eventId),
    inLastForm: steering.length - notInForm.length,
  };
};

interface WordsAndForms {
  readonly steering: Pick<ReturnType<typeof jobSteeringStore>, "ofJob">;
  readonly forms: Pick<JobForms, "ofJob">;
}

export const wordsAndFormsOf = Effect.fnUntraced(function* wordsAndFormsOf(
  stores: WordsAndForms,
  jobId: string
) {
  const forms = yield* stores.forms.ofJob(jobId);
  const steering = yield* stores.steering.ofJob(jobId);
  return { words: wordsForTurn(steering, forms), forms };
});

export type JobSteeringOutcome =
  | "Steered"
  | "AlreadySteered"
  | "Ended"
  | "NotFound";

export const jobSteeringStore = (database: EffectSQLiteDoDatabase) => {
  const steer = (jobId: string, words: readonly JobSteering[]) =>
    database.transaction(() =>
      Effect.gen(function* steerEffect() {
        const [job] = yield* database
          .select({ status: backgroundJobs.status })
          .from(backgroundJobs)
          .where(eq(backgroundJobs.jobId, jobId));
        if (job === undefined) {
          return "NotFound" satisfies JobSteeringOutcome;
        }
        if (job.status !== "running") {
          return "Ended" satisfies JobSteeringOutcome;
        }
        const receivedAt = DateTime.formatIso(yield* DateTime.now);
        const inserted = yield* database
          .insert(backgroundJobSteering)
          .values(
            words.map(({ eventId, text }) => ({
              jobId,
              eventId,
              text,
              receivedAt,
            }))
          )
          .onConflictDoNothing()
          .returning({ eventId: backgroundJobSteering.eventId });
        if (inserted.length === 0) {
          return "AlreadySteered" satisfies JobSteeringOutcome;
        }
        yield* endOpenWait(database, jobId, "steering");
        return "Steered" satisfies JobSteeringOutcome;
      })
    );

  const ofJob = (jobId: string) =>
    database
      .select({
        eventId: backgroundJobSteering.eventId,
        text: backgroundJobSteering.text,
        readInStep: backgroundJobSteering.readInStep,
      })
      .from(backgroundJobSteering)
      .where(eq(backgroundJobSteering.jobId, jobId))
      .orderBy(asc(backgroundJobSteering.receivedAt), sql`rowid`);

  const isOfAJob = (eventId: string) =>
    Effect.all([
      database
        .select({ jobId: backgroundJobSteering.jobId })
        .from(backgroundJobSteering)
        .where(eq(backgroundJobSteering.eventId, eventId))
        .limit(1),
      database
        .select({ jobId: backgroundJobs.jobId })
        .from(backgroundJobs)
        .where(eq(backgroundJobs.startEventId, eventId))
        .limit(1),
    ]).pipe(Effect.map((rows) => rows.some((found) => found.length > 0)));

  const hasNewWords = (jobId: string, readNow: readonly string[] = []) =>
    ofJob(jobId).pipe(
      Effect.map((words) =>
        words.some(
          ({ eventId, readInStep }) =>
            readInStep === null && !readNow.includes(eventId)
        )
      )
    );

  const markRead = (jobId: string, { eventIds, inStep }: WordsRead) =>
    database
      .update(backgroundJobSteering)
      .set({ readInStep: inStep })
      .where(
        and(
          eq(backgroundJobSteering.jobId, jobId),
          inArray(backgroundJobSteering.eventId, [...eventIds]),
          isNull(backgroundJobSteering.readInStep)
        )
      );

  const deleteOfJob = (jobId: string) =>
    database
      .delete(backgroundJobSteering)
      .where(eq(backgroundJobSteering.jobId, jobId));

  return { steer, ofJob, isOfAJob, hasNewWords, markRead, deleteOfJob };
};
