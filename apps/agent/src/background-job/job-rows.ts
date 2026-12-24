import { and, eq } from "drizzle-orm";

import { backgroundJobs } from "./background-job-schema.ts";

export const endedContent: Pick<
  typeof backgroundJobs.$inferInsert,
  "foundUrls" | "notepad" | "startContext"
> = { startContext: null, notepad: null, foundUrls: [] };

export const atStep = (jobId: string, stepNumber: number) =>
  and(
    eq(backgroundJobs.jobId, jobId),
    eq(backgroundJobs.status, "running"),
    eq(backgroundJobs.stepsDone, stepNumber - 1)
  );
