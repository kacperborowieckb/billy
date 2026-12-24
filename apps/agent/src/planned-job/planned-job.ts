import type { JobTrust } from "../background-job/job-trust.ts";
import type { GoalJobKind } from "../goal-lesson/goal-lesson-values.ts";
import type { plannedJobs } from "./planned-job-schema.ts";
import type { PlannedJobState } from "./planned-job-values.ts";

export interface PlannedWork {
  readonly task: string;
  readonly reason: string;
  readonly kind: GoalJobKind;
  readonly privateWords: readonly string[];
  readonly findingIds: readonly string[];
  readonly dueAt: string;
  readonly trust: JobTrust;
  readonly recordIds: readonly string[];
}

export interface PlannedJob extends PlannedWork {
  readonly plannedJobId: string;
  readonly goalPlanId: string;
  readonly scheduleId: string;
  readonly state: PlannedJobState;
  readonly plannedAt: string;
  readonly changedAt: string;
}

export const plannedJobOf = (
  row: typeof plannedJobs.$inferSelect
): PlannedJob => ({
  plannedJobId: row.plannedJobId,
  goalPlanId: row.goalPlanId,
  scheduleId: row.scheduleId,
  task: row.task,
  reason: row.reason,
  kind: row.kind,
  privateWords: row.privateWords,
  findingIds: row.findingIds,
  dueAt: row.dueAt,
  state: row.state,
  trust: {
    trustLevel: row.trustLevel,
    sourceConnections: row.sourceConnections,
    ownAccountsRead: row.ownAccountsRead,
    gotUntrustedFileText: row.gotUntrustedFileText,
    mayHoldPrivateText: row.mayHoldPrivateText,
    knowsPrivateText: row.knowsPrivateText,
  },
  recordIds: row.recordIds,
  plannedAt: row.plannedAt,
  changedAt: row.changedAt,
});
