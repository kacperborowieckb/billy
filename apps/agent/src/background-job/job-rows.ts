import { and, eq } from "drizzle-orm";

import { backgroundJobs } from "./background-job-schema.ts";

export const endedContent = { startContext: null, notepad: null } as const;

export const atStep = (jobId: string, stepNumber: number) =>
  and(
    eq(backgroundJobs.jobId, jobId),
    eq(backgroundJobs.status, "running"),
    eq(backgroundJobs.stepsDone, stepNumber - 1)
  );
