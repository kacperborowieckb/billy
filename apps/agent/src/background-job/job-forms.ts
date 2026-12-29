import { and, asc, eq, inArray, isNotNull, isNull, max, ne } from "drizzle-orm";
import { DateTime, Duration, Effect, Option } from "effect";

import type { SendOutcomeName } from "../form-send/send-outcome.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { formsOfReport } from "../prepared-form/prepared-form.ts";
import type { FormReport } from "../prepared-form/prepared-form.ts";
import {
  backgroundJobForms,
  backgroundJobs,
  backgroundJobSteering,
} from "./background-job-schema.ts";
import type { InsertJobMessage, JobMessage } from "./job-message-queue.ts";
import { stepNumberOfTurnEventId } from "./job-turn-event-id.ts";

type Database = AgentStorage["Service"]["database"];

export type JobForm = typeof backgroundJobForms.$inferSelect;

export type FormKey = Pick<JobForm, "jobId" | "formNumber">;

export interface NewJobForm {
  readonly jobId: string;
  readonly preparedInEventId: string;
  readonly report: FormReport;
}

export const lastReadyFormOf = (forms: readonly JobForm[]) => {
  const lastReady = forms.findLast(
    ({ report }) => formsOfReport(report).length > 0
  );
  return (
    lastReady && {
      formNumber: lastReady.formNumber,
      preparedInStep: stepNumberOfTurnEventId(lastReady.preparedInEventId),
    }
  );
};

const longestQuestion = Duration.days(7);

export const deleteFormsOf = (database: Database, jobIds: readonly string[]) =>
  database
    .delete(backgroundJobForms)
    .where(inArray(backgroundJobForms.jobId, [...jobIds]));

const isForm = ({ jobId, formNumber }: FormKey) =>
  and(
    eq(backgroundJobForms.jobId, jobId),
    eq(backgroundJobForms.formNumber, formNumber)
  );

const outcomesWithNothingSent: ReadonlySet<SendOutcomeName> = new Set([
  "changed",
  "expired",
  "failed",
  "withdrawn",
]);

export const isBeyondStop = ({
  sendStartedAt,
  sendOutcome,
}: Pick<JobForm, "sendOutcome" | "sendStartedAt">) =>
  sendStartedAt !== null &&
  (sendOutcome === null || !outcomesWithNothingSent.has(sendOutcome));

const isNotSent = (jobId: string, formNumbers: readonly number[]) =>
  and(
    eq(backgroundJobForms.jobId, jobId),
    inArray(backgroundJobForms.formNumber, [...formNumbers]),
    isNull(backgroundJobForms.sendStartedAt)
  );

const nowIso = Effect.map(DateTime.now, DateTime.formatIso);

export const jobFormsOf = (
  database: Database,
  insertMessage: InsertJobMessage
) => {
  const ofJob = (jobId: string) =>
    database
      .select()
      .from(backgroundJobForms)
      .where(eq(backgroundJobForms.jobId, jobId))
      .orderBy(asc(backgroundJobForms.formNumber));

  const byKey = (key: FormKey) =>
    database
      .select()
      .from(backgroundJobForms)
      .where(isForm(key))
      .pipe(Effect.map(([row]) => Option.fromUndefinedOr(row)));

  const runningJob = (jobId: string) =>
    database
      .select({ trustLevel: backgroundJobs.trustLevel })
      .from(backgroundJobs)
      .where(
        and(
          eq(backgroundJobs.jobId, jobId),
          eq(backgroundJobs.status, "running")
        )
      )
      .pipe(Effect.map(([row]) => row));

  const keep = (form: NewJobForm) =>
    database.transaction(() =>
      Effect.gen(function* keepEffect() {
        if ((yield* runningJob(form.jobId)) === undefined) {
          return Option.none<number>();
        }
        const [last] = yield* database
          .select({ number: max(backgroundJobForms.formNumber) })
          .from(backgroundJobForms)
          .where(eq(backgroundJobForms.jobId, form.jobId));
        const formNumber = (last?.number ?? 0) + 1;
        yield* database.insert(backgroundJobForms).values({
          ...form,
          formNumber,
        });
        return Option.some(formNumber);
      })
    );

  const remove = (key: FormKey) =>
    database.delete(backgroundJobForms).where(isForm(key));

  const withdraw = (jobId: string, formNumbers: readonly number[]) =>
    database
      .update(backgroundJobForms)
      .set({ sendOutcome: "withdrawn" })
      .where(
        and(
          isNotSent(jobId, formNumbers),
          isNull(backgroundJobForms.sendOutcome)
        )
      );

  const offerAgain = ({ jobId, formNumber }: FormKey) =>
    database
      .update(backgroundJobForms)
      .set({ sendOutcome: null })
      .where(
        and(
          isNotSent(jobId, [formNumber]),
          eq(backgroundJobForms.sendOutcome, "withdrawn")
        )
      );

  const askOwner = (key: FormKey, message: JobMessage) =>
    database.transaction(() =>
      Effect.gen(function* askOwnerEffect() {
        const job = yield* runningJob(key.jobId);
        if (job === undefined) {
          return false;
        }
        const asked = yield* database
          .update(backgroundJobForms)
          .set({ askedAt: yield* nowIso })
          .where(
            and(
              isForm(key),
              isNull(backgroundJobForms.askedAt),
              isNull(backgroundJobForms.sendOutcome)
            )
          )
          .returning({ formNumber: backgroundJobForms.formNumber });
        if (asked.length === 0) {
          return false;
        }
        yield* insertMessage(key.jobId, { ...message, ...job });
        return true;
      })
    );

  const waitsForDetail = Effect.fnUntraced(function* waitsForDetail(
    jobId: string
  ) {
    const forms = (yield* ofJob(jobId)).filter(
      ({ askedAt, sendOutcome }) => askedAt !== null && sendOutcome === null
    );
    if (forms.length === 0) {
      return Option.none<JobForm>();
    }
    const words = yield* database
      .select({ receivedAt: backgroundJobSteering.receivedAt })
      .from(backgroundJobSteering)
      .where(eq(backgroundJobSteering.jobId, jobId));
    const oldestAsked = DateTime.formatIso(
      DateTime.subtractDuration(yield* DateTime.now, longestQuestion)
    );
    return Option.fromUndefinedOr(
      forms.find(
        ({ askedAt }) =>
          askedAt !== null &&
          askedAt > oldestAsked &&
          !words.some(({ receivedAt }) => receivedAt > askedAt)
      )
    );
  });

  const jobsThatAsked = database
    .selectDistinct({ jobId: backgroundJobForms.jobId })
    .from(backgroundJobForms)
    .where(
      and(
        isNotNull(backgroundJobForms.askedAt),
        isNull(backgroundJobForms.sendOutcome)
      )
    )
    .pipe(Effect.map((rows) => rows.map(({ jobId }) => jobId)));

  const claimSend = (key: FormKey) =>
    database.transaction(() =>
      Effect.gen(function* claimSendEffect() {
        if ((yield* runningJob(key.jobId)) === undefined) {
          return false;
        }
        const claimed = yield* database
          .update(backgroundJobForms)
          .set({ sendStartedAt: yield* nowIso })
          .where(
            and(
              isForm(key),
              isNull(backgroundJobForms.sendStartedAt),
              isNull(backgroundJobForms.sendOutcome)
            )
          )
          .returning({ formNumber: backgroundJobForms.formNumber });
        return claimed.length > 0;
      })
    );

  const jobThatIsKept = (jobId: string) =>
    database
      .select({ trustLevel: backgroundJobs.trustLevel })
      .from(backgroundJobs)
      .where(
        and(
          eq(backgroundJobs.jobId, jobId),
          ne(backgroundJobs.status, "forgotten")
        )
      )
      .pipe(Effect.map(([row]) => row));

  const settleSend = (
    key: FormKey,
    outcome: SendOutcomeName,
    message: JobMessage
  ) =>
    database.transaction(() =>
      Effect.gen(function* settleSendEffect() {
        const isGone = Option.isNone(yield* byKey(key));
        const settled = yield* database
          .update(backgroundJobForms)
          .set({ sendOutcome: outcome })
          .where(and(isForm(key), isNull(backgroundJobForms.sendOutcome)))
          .returning({ formNumber: backgroundJobForms.formNumber });
        const job = yield* jobThatIsKept(key.jobId);
        if ((settled.length === 0 && !isGone) || job === undefined) {
          return false;
        }
        yield* insertMessage(key.jobId, {
          ...message,
          ...job,
          answersTap: outcome !== "expired",
        });
        return true;
      })
    );

  const settleCode = (key: FormKey, outcome: SendOutcomeName) =>
    database
      .update(backgroundJobForms)
      .set({ sendOutcome: outcome })
      .where(and(isForm(key), eq(backgroundJobForms.sendOutcome, "asks_code")));

  const tell = Effect.fnUntraced(function* tell(
    jobId: string,
    message: JobMessage
  ) {
    const job = yield* jobThatIsKept(jobId);
    if (job !== undefined) {
      yield* insertMessage(jobId, { ...message, ...job, answersTap: true });
    }
  });

  return {
    keep,
    remove,
    withdraw,
    offerAgain,
    ofJob,
    byKey,
    askOwner,
    waitsForDetail,
    jobsThatAsked,
    claimSend,
    settleSend,
    settleCode,
    tell,
  };
};

export type JobForms = ReturnType<typeof jobFormsOf>;
