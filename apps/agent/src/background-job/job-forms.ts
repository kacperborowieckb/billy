import { asc, eq, inArray, max } from "drizzle-orm";
import { Effect, Option } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import type { FormReport } from "../prepared-form/prepared-form.ts";
import { backgroundJobForms, backgroundJobs } from "./background-job-schema.ts";

type Database = AgentStorage["Service"]["database"];

export type JobForm = typeof backgroundJobForms.$inferSelect;

export interface NewJobForm {
  readonly jobId: string;
  readonly preparedInEventId: string;
  readonly report: FormReport;
}

export const deleteFormsOf = (database: Database, jobIds: readonly string[]) =>
  database
    .delete(backgroundJobForms)
    .where(inArray(backgroundJobForms.jobId, [...jobIds]));

export const jobFormsOf = (database: Database) => {
  const ofJob = (jobId: string) =>
    database
      .select()
      .from(backgroundJobForms)
      .where(eq(backgroundJobForms.jobId, jobId))
      .orderBy(asc(backgroundJobForms.formNumber));

  const keep = (form: NewJobForm) =>
    database.transaction(() =>
      Effect.gen(function* keepEffect() {
        const [job] = yield* database
          .select({ status: backgroundJobs.status })
          .from(backgroundJobs)
          .where(eq(backgroundJobs.jobId, form.jobId));
        if (job?.status !== "running") {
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

  return { keep, ofJob };
};
