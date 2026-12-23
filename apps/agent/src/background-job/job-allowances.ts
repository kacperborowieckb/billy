import { and, eq, sql } from "drizzle-orm";
import { Effect } from "effect";

import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { backgroundJobs } from "./background-job-schema.ts";
import type { QueuedJobMessage } from "./background-jobs.ts";

type Database = AgentStorage["Service"]["database"];

export interface JobUse {
  readonly costUsd: number;
  readonly jobTurns: number;
  readonly workMillis: number;
}

export interface JobAllowance {
  readonly workMillis: number;
  readonly from: JobUse;
  readonly asksToKeepGoing: boolean;
  readonly keptGoing: boolean;
}

export const jobAllowanceOf = (
  row: typeof backgroundJobs.$inferSelect
): JobAllowance => ({
  workMillis: row.workMillis,
  from: {
    costUsd: row.allowanceFromCostUsd,
    jobTurns: row.allowanceFromJobTurns,
    workMillis: row.allowanceFromWorkMillis,
  },
  asksToKeepGoing: row.asksToKeepGoing,
  keptGoing: row.keptGoing,
});

export const jobAllowanceQueriesOf = <InsertFailure>(
  database: Database,
  insertMessage: (
    jobId: string,
    message: QueuedJobMessage
  ) => Effect.Effect<void, InsertFailure>
) => {
  const addWorkTime = (jobId: string, millis: number) =>
    database
      .update(backgroundJobs)
      .set({ workMillis: sql`${backgroundJobs.workMillis} + ${millis}` })
      .where(
        and(
          eq(backgroundJobs.jobId, jobId),
          eq(backgroundJobs.status, "running")
        )
      );

  const askToKeepGoing = (jobId: string, text: string) =>
    database.transaction(() =>
      Effect.gen(function* askToKeepGoingEffect() {
        const [row] = yield* database
          .update(backgroundJobs)
          .set({ asksToKeepGoing: true })
          .where(
            and(
              eq(backgroundJobs.jobId, jobId),
              eq(backgroundJobs.status, "running"),
              eq(backgroundJobs.asksToKeepGoing, false)
            )
          )
          .returning();
        if (row === undefined) {
          return false;
        }
        yield* insertMessage(jobId, {
          kind: "keep_going",
          text,
          trustLevel: row.trustLevel,
        });
        return true;
      })
    );

  const keepGoing = (jobId: string, costUsd: number) =>
    database
      .update(backgroundJobs)
      .set({
        asksToKeepGoing: false,
        keptGoing: true,
        allowanceFromCostUsd: costUsd,
        allowanceFromJobTurns: sql`${backgroundJobs.stepsDone}`,
        allowanceFromWorkMillis: sql`${backgroundJobs.workMillis}`,
      })
      .where(
        and(
          eq(backgroundJobs.jobId, jobId),
          eq(backgroundJobs.status, "running"),
          eq(backgroundJobs.asksToKeepGoing, true)
        )
      )
      .returning({ jobId: backgroundJobs.jobId })
      .pipe(Effect.map((rows) => rows.length > 0));

  return { addWorkTime, askToKeepGoing, keepGoing };
};
