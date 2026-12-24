import { and, eq, isNotNull, not, sql } from "drizzle-orm";

import { backgroundJobs } from "./background-job-schema.ts";

const hasOpenWait = sql`(${backgroundJobs.wait} IS NOT NULL AND json_extract(${backgroundJobs.wait}, '$.ended') IS NULL)`;

const isRunning = eq(backgroundJobs.status, "running");

const waitsForBudget = isNotNull(backgroundJobs.budgetWaitUntil);

const rests = sql`(${hasOpenWait} OR ${waitsForBudget})`;

export const isInOpenWait = and(isRunning, hasOpenWait);

export const isWaitingForBudget = and(isRunning, waitsForBudget);

export const isWaitingJob = and(isRunning, rests);

export const isRunningOutsideWait = and(isRunning, not(rests));

export const hasDueRunner = and(
  isRunning,
  isNotNull(backgroundJobs.runnerDueAt)
);

export const namesWatchInWait = (triggerId: string) =>
  eq(sql`json_extract(${backgroundJobs.wait}, '$.triggerId')`, triggerId);
