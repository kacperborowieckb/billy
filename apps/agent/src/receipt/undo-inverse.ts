import { Schema } from "effect";

import { OpenLoopClosedReasonSchema } from "../notes/open-loop.ts";

const StoredOpenLoopFields = {
  kind: Schema.String,
  dueAt: Schema.optionalKey(Schema.String),
};

export const UndoInverseSchema = Schema.Union([
  Schema.TaggedStruct("CancelSchedule", {
    scheduleId: Schema.String,
    changedAt: Schema.String,
  }),
  Schema.TaggedStruct("ReopenOpenLoop", {
    noteId: Schema.String,
    earlier: Schema.Struct(StoredOpenLoopFields),
    closed: Schema.Struct({
      ...StoredOpenLoopFields,
      reason: OpenLoopClosedReasonSchema,
      checkedAt: Schema.String,
    }),
  }),
]);

export type UndoInverse = typeof UndoInverseSchema.Type;

export const UndoInverseJsonSchema = Schema.fromJsonString(UndoInverseSchema);
