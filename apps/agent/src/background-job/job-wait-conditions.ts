import { and, eq, isNotNull, not, sql } from "drizzle-orm";

import { backgroundJobs } from "./background-job-schema.ts";

const hasOpenWait = sql`(${backgroundJobs.wait} IS NOT NULL AND json_extract(${backgroundJobs.wait}, '$.ended') IS NULL)`;

const isRunning = eq(backgroundJobs.status, "running");

export const isWaitingJob = and(isRunning, hasOpenWait);

export const isRunningOutsideWait = and(isRunning, not(hasOpenWait));

export const hasDueRunner = and(
  isRunning,
  isNotNull(backgroundJobs.runnerDueAt)
);

export const namesWatchInWait = (triggerId: string) =>
  eq(sql`json_extract(${backgroundJobs.wait}, '$.triggerId')`, triggerId);
