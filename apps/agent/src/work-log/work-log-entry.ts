import { raisedTrust } from "../background-job/job-trust.ts";
import type { JobTrust } from "../background-job/job-trust.ts";
import type { workLogEntries } from "./work-log-schema.ts";
import type {
  RunOutcome,
  WorkLogEntryKind,
  WorkLogSubject,
} from "./work-log-values.ts";

export interface WorkLogEntry {
  readonly sequence: number;
  readonly entryId: string;
  readonly subject: WorkLogSubject;
  readonly runId: string;
  readonly jobId: string | null;
  readonly kind: WorkLogEntryKind;
  readonly outcome: RunOutcome | null;
  readonly text: string | null;
  readonly findingKey: string | null;
  readonly isNew: boolean | null;
  readonly costUsd: number | null;
  readonly trust: JobTrust;
  readonly recordedAt: string;
  readonly isCorrected: boolean;
}

type WorkLogRow = typeof workLogEntries.$inferSelect;

export const workLogEntryOf = (row: WorkLogRow): WorkLogEntry => ({
  sequence: row.sequence,
  entryId: row.entryId,
  subject: { kind: row.subjectKind, id: row.subjectId },
  runId: row.runId,
  jobId: row.jobId,
  kind: row.kind,
  outcome: row.outcome,
  text: row.text,
  findingKey: row.findingKey,
  isNew: row.isNew,
  costUsd: row.costUsd,
  trust: {
    trustLevel: row.trustLevel,
    sourceConnections: row.sourceConnections,
    ownAccountsRead: row.ownAccountsRead,
    gotUntrustedFileText: row.gotUntrustedFileText,
    mayHoldPrivateText: row.mayHoldPrivateText,
    knowsPrivateText: row.knowsPrivateText,
  },
  recordedAt: row.recordedAt,
  isCorrected: row.correctedAt !== null,
});

export const keyCoveredByTrustOf = ({
  findingKey,
  isCorrected,
}: Pick<WorkLogEntry, "findingKey" | "isCorrected">) =>
  isCorrected ? null : findingKey;

export const trustOfOwnerWords: JobTrust = {
  trustLevel: "owner",
  sourceConnections: [],
  ownAccountsRead: [],
  gotUntrustedFileText: false,
  mayHoldPrivateText: false,
  knowsPrivateText: false,
};

export const trustOfEntries = (entries: readonly WorkLogEntry[]): JobTrust => {
  let trust = trustOfOwnerWords;
  for (const entry of entries) {
    trust = raisedTrust(trust, entry.trust);
  }
  return trust;
};
