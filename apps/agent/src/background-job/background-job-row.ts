import { Option, Schema } from "effect";

import type { PageUpdate } from "../billy-page/page-update.ts";
import type { backgroundJobs } from "./background-job-schema.ts";
import type { JobOrigin, JobStatus } from "./background-job-values.ts";
import { jobAllowanceOf } from "./job-allowances.ts";
import type { JobAllowance } from "./job-allowances.ts";
import { decodeStartContext } from "./job-start-context.ts";
import type { JobStartContext } from "./job-start-context.ts";
import type { JobTrust } from "./job-trust.ts";
import type { JobWait } from "./job-wait.ts";

const ConnectionsJson = Schema.fromJsonString(Schema.Array(Schema.String));
export const encodeConnections = Schema.encodeSync(ConnectionsJson);
const decodeConnections = Schema.decodeUnknownSync(ConnectionsJson);

export interface BackgroundJob {
  readonly jobId: string;
  readonly origin: JobOrigin;
  readonly status: JobStatus;
  readonly workflowInstanceId: string;
  readonly startEventId: string;
  readonly subjectId: string | null;
  readonly askedInEventId: string | null;
  readonly waitsForPlace: boolean;
  readonly startContext: Option.Option<JobStartContext>;
  readonly trust: JobTrust;
  readonly recordIds: readonly string[];
  readonly notepad: string | null;
  readonly stepsDone: number;
  readonly allowance: JobAllowance;
  readonly foundUrls: readonly string[];
  readonly pageUpdate: PageUpdate | null;
  readonly wait: JobWait | null;
  readonly budgetWaitUntil: string | null;
}

type JobRow = typeof backgroundJobs.$inferSelect;

export const jobOfRow = (row: JobRow): BackgroundJob => ({
  jobId: row.jobId,
  origin: row.origin,
  status: row.status,
  workflowInstanceId: row.workflowInstanceId,
  startEventId: row.startEventId,
  subjectId: row.subjectId,
  askedInEventId: row.askedInEventId,
  waitsForPlace: row.waitsForPlace,
  startContext: Option.fromNullishOr(row.startContext).pipe(
    Option.map(decodeStartContext)
  ),
  trust: {
    trustLevel: row.trustLevel,
    sourceConnections: decodeConnections(row.sourceConnections),
    ownAccountsRead: decodeConnections(row.ownAccountsRead),
    gotUntrustedFileText: row.gotUntrustedFileText,
    mayHoldPrivateText: row.mayHoldPrivateText,
    knowsPrivateText: row.knowsPrivateText,
  },
  recordIds: row.recordIds,
  notepad: row.notepad,
  stepsDone: row.stepsDone,
  allowance: jobAllowanceOf(row),
  foundUrls: row.foundUrls,
  pageUpdate: row.pageUpdate,
  wait: row.wait,
  budgetWaitUntil: row.budgetWaitUntil,
});
