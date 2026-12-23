import { Schema } from "effect";

import { trustLevels } from "../personal-agent/storage-values.ts";
import {
  runOutcomes,
  workLogEntryKinds,
  workLogSubjectKinds,
} from "./work-log-values.ts";

const Ids = Schema.Array(Schema.String);

export const WorkLogRowSchema = Schema.Struct({
  sequence: Schema.Int,
  entryId: Schema.String,
  subjectKind: Schema.Literals(workLogSubjectKinds),
  subjectId: Schema.String,
  runId: Schema.String,
  jobId: Schema.NullOr(Schema.String),
  eventId: Schema.String,
  kind: Schema.Literals(workLogEntryKinds),
  outcome: Schema.NullOr(Schema.Literals(runOutcomes)),
  text: Schema.NullOr(Schema.String),
  findingKey: Schema.NullOr(Schema.String),
  isNew: Schema.NullOr(Schema.Boolean),
  costUsd: Schema.NullOr(Schema.Finite),
  trustLevel: Schema.Literals(trustLevels),
  sourceConnections: Ids,
  ownAccountsRead: Ids,
  gotUntrustedFileText: Schema.Boolean,
  mayHoldPrivateText: Schema.Boolean,
  knowsPrivateText: Schema.Boolean,
  recordIds: Ids,
  recordedAt: Schema.String,
  correctedAt: Schema.NullOr(Schema.String),
});

export const WorkLogChangeSchema = Schema.Struct({
  earlier: Schema.Array(WorkLogRowSchema),
  correctedAt: Schema.optionalKey(Schema.String),
});

export type WorkLogChange = typeof WorkLogChangeSchema.Type;
