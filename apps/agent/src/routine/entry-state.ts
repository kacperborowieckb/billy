import { Schema } from "effect";

import { trustLevels } from "../personal-agent/storage-values.ts";
import { entryOrigins, recordStates } from "./routine-values.ts";

const EntryRowSchema = Schema.Struct({
  entryId: Schema.String,
  routineId: Schema.String,
  trackerId: Schema.String,
  trackerVersion: Schema.Int,
  period: Schema.String,
  values: Schema.String,
  origin: Schema.Literals(entryOrigins),
  recordState: Schema.Literals(recordStates),
  trustLevel: Schema.Literals(trustLevels),
  sourceEventId: Schema.String,
  createdAt: Schema.String,
});

const EntryRevisionSchema = Schema.Struct({
  revisionId: Schema.String,
  entryId: Schema.String,
  routineId: Schema.String,
  trackerId: Schema.String,
  values: Schema.String,
  sourceEventId: Schema.String,
  revisedAt: Schema.String,
});

const CheckInAnswerRowSchema = Schema.Struct({
  routineId: Schema.String,
  routineVersion: Schema.Int,
  period: Schema.String,
  entryId: Schema.String,
  sourceEventId: Schema.String,
  answeredAt: Schema.String,
});

const EntryRecordSchema = Schema.Struct({
  row: EntryRowSchema,
  revisions: Schema.Array(EntryRevisionSchema),
  checkInAnswers: Schema.Array(CheckInAnswerRowSchema),
});

export type EntryRecord = typeof EntryRecordSchema.Type;

export const isSameEntryRecord = Schema.toEquivalence(EntryRecordSchema);

export const EntryChangeSchema = Schema.Struct({
  entryId: Schema.String,
  earlier: Schema.optionalKey(EntryRecordSchema),
  after: Schema.optionalKey(EntryRecordSchema),
});

export type EntryChange = typeof EntryChangeSchema.Type;

export type EntryChangeKind = "logged" | "deleted" | "confirmed" | "corrected";

export const entryChangeKindOf = (
  changes: readonly EntryChange[]
): EntryChangeKind => {
  if (changes.every(({ earlier }) => earlier === undefined)) {
    return "logged";
  }
  if (changes.every(({ after }) => after === undefined)) {
    return "deleted";
  }
  return changes.every(
    ({ earlier, after }) =>
      earlier?.row.recordState === "draft" &&
      after?.row.recordState === "confirmed"
  )
    ? "confirmed"
    : "corrected";
};

export const routineIdsOfEntryChanges = (changes: readonly EntryChange[]) => [
  ...new Set(
    changes.flatMap(({ earlier, after }) => {
      const record = after ?? earlier;
      return record === undefined ? [] : [record.row.routineId];
    })
  ),
];
