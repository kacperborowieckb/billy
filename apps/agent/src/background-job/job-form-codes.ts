import {
  and,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { DateTime, Duration, Effect, Option } from "effect";

import { hostOfReport } from "../form-send/form-lines.ts";
import type { SendOutcomeName } from "../form-send/send-outcome.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import {
  backgroundJobFormCodes,
  backgroundJobForms,
} from "./background-job-schema.ts";
import type { FormKey, JobForms } from "./job-forms.ts";
import type { JobMessage } from "./job-message-queue.ts";

type Database = AgentStorage["Service"]["database"];

export type FormCodeWait = typeof backgroundJobFormCodes.$inferSelect;

export interface NewFormCodeWait extends FormKey {
  readonly host: string;
  readonly url: string;
  readonly until: DateTime.Utc;
}

export interface ExpectedCode extends FormKey {
  readonly host: string;
  readonly state: "sending" | "waiting" | "ended";
}

const marginAfterHold = Duration.minutes(2);

const isWait = ({ jobId, formNumber }: FormKey) =>
  and(
    eq(backgroundJobFormCodes.jobId, jobId),
    eq(backgroundJobFormCodes.formNumber, formNumber)
  );

const isOpenWait = (key: FormKey) =>
  and(isWait(key), isNull(backgroundJobFormCodes.endedAt));

const nowIso = Effect.map(DateTime.now, DateTime.formatIso);

const formMessage = (text: string): JobMessage => ({ kind: "form", text });

export const deleteFormCodesOf = (
  database: Database,
  jobIds: readonly string[]
) =>
  database
    .delete(backgroundJobFormCodes)
    .where(inArray(backgroundJobFormCodes.jobId, [...jobIds]));

export const formCodeAlarmsAt = (database: Database) =>
  database
    .select({ until: backgroundJobFormCodes.until })
    .from(backgroundJobFormCodes)
    .where(isNull(backgroundJobFormCodes.endedAt))
    .pipe(
      Effect.map((rows) =>
        rows.map(({ until }) =>
          Option.map(
            DateTime.make(until),
            DateTime.addDuration(marginAfterHold)
          )
        )
      )
    );

export const jobFormCodesOf = (
  database: Database,
  forms: Pick<JobForms, "settleCode" | "settleSend" | "tell">
) => {
  const byKey = (key: FormKey) =>
    database
      .select()
      .from(backgroundJobFormCodes)
      .where(isWait(key))
      .pipe(Effect.map(([row]) => Option.fromUndefinedOr(row)));

  const ask = ({ until, ...wait }: NewFormCodeWait, text: string) =>
    database.transaction(() =>
      Effect.gen(function* askEffect() {
        if (!(yield* forms.settleSend(wait, "asks_code", formMessage(text)))) {
          return;
        }
        yield* database
          .delete(backgroundJobFormCodes)
          .where(isNotNull(backgroundJobFormCodes.endedAt));
        yield* database
          .insert(backgroundJobFormCodes)
          .values({ ...wait, until: DateTime.formatIso(until) });
      })
    );

  const claim = (key: FormKey) =>
    Effect.gen(function* claimEffect() {
      const claimed = yield* database
        .update(backgroundJobFormCodes)
        .set({ enteredAt: yield* nowIso })
        .where(and(isOpenWait(key), isNull(backgroundJobFormCodes.enteredAt)))
        .returning();
      return Option.fromUndefinedOr(claimed[0]);
    });

  const askAgain = (key: FormKey, until: DateTime.Utc, text: string) =>
    database.transaction(() =>
      Effect.gen(function* askAgainEffect() {
        const asked = yield* database
          .update(backgroundJobFormCodes)
          .set({
            until: DateTime.formatIso(until),
            enteredAt: null,
            questions: sql`${backgroundJobFormCodes.questions} + 1`,
          })
          .where(isOpenWait(key))
          .returning();
        if (asked.length > 0) {
          yield* forms.tell(key.jobId, formMessage(text));
        }
      })
    );

  const end = (key: FormKey, outcome: SendOutcomeName, text: string) =>
    database.transaction(() =>
      Effect.gen(function* endEffect() {
        const ended = yield* database
          .update(backgroundJobFormCodes)
          .set({ endedAt: yield* nowIso })
          .where(isOpenWait(key))
          .returning();
        if (ended.length === 0) {
          return false;
        }
        if (outcome !== "unconfirmed") {
          yield* remove(key);
        }
        yield* forms.settleCode(key, outcome);
        yield* forms.tell(key.jobId, formMessage(text));
        return true;
      })
    );

  const remove = (key: FormKey) =>
    database.delete(backgroundJobFormCodes).where(isWait(key));

  const tellLate = (key: FormKey, text: string) =>
    database.transaction(() =>
      Effect.andThen(remove(key), forms.tell(key.jobId, formMessage(text)))
    );

  const waitsForCode = (jobId: string) =>
    database
      .select({ formNumber: backgroundJobFormCodes.formNumber })
      .from(backgroundJobFormCodes)
      .where(
        and(
          eq(backgroundJobFormCodes.jobId, jobId),
          isNull(backgroundJobFormCodes.endedAt)
        )
      )
      .pipe(Effect.map((rows) => rows.length > 0));

  const lost = Effect.gen(function* lostEffect() {
    const lastEnd = DateTime.formatIso(
      DateTime.subtractDuration(yield* DateTime.now, marginAfterHold)
    );
    return yield* database
      .select()
      .from(backgroundJobFormCodes)
      .where(
        and(
          isNull(backgroundJobFormCodes.endedAt),
          lte(backgroundJobFormCodes.until, lastEnd)
        )
      );
  });

  const expected = Effect.fnUntraced(function* expected(
    lateMillis: number
  ): Effect.fn.Return<Option.Option<ExpectedCode>, unknown> {
    const since = DateTime.formatIso(
      DateTime.subtract(yield* DateTime.now, { milliseconds: lateMillis })
    );
    const [wait] = yield* database
      .select()
      .from(backgroundJobFormCodes)
      .where(
        or(
          isNull(backgroundJobFormCodes.endedAt),
          gt(backgroundJobFormCodes.endedAt, since)
        )
      )
      .orderBy(
        sql`${backgroundJobFormCodes.endedAt} IS NOT NULL`,
        desc(backgroundJobFormCodes.until)
      )
      .limit(1);
    if (wait !== undefined && wait.endedAt === null) {
      return Option.some({ ...wait, state: "waiting" });
    }
    const [sending] = yield* database
      .select()
      .from(backgroundJobForms)
      .where(
        and(
          isNotNull(backgroundJobForms.sendStartedAt),
          gt(backgroundJobForms.sendStartedAt, since),
          isNull(backgroundJobForms.sendOutcome)
        )
      )
      .limit(1);
    if (sending !== undefined) {
      const { jobId, formNumber, report } = sending;
      return Option.some({
        jobId,
        formNumber,
        host: hostOfReport(report),
        state: "sending",
      });
    }
    return wait === undefined
      ? Option.none()
      : Option.some({ ...wait, state: "ended" });
  });

  return {
    byKey,
    ask,
    claim,
    askAgain,
    end,
    tellLate,
    waitsForCode,
    lost,
    expected,
  };
};

export type JobFormCodes = ReturnType<typeof jobFormCodesOf>;
