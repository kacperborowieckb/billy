import { Schema } from "effect";

import { AppliedStyleChangeSchema } from "../profile/style-change.ts";

export const styleNotSavedCauses = [
  "daily_limit",
  "model_failed",
  "invalid_answer",
  "timed_out",
  "unknown_rule",
  "owner_rule",
  "too_many_learned_rules",
  "profile_full",
] as const;

export type StyleNotSavedCause = (typeof styleNotSavedCauses)[number];

const runFields = { readThrough: Schema.String };

export const StyleLearningOutputSchema = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("saved"),
    ...runFields,
    changes: Schema.Array(AppliedStyleChangeSchema),
  }),
  Schema.Struct({ status: Schema.Literal("no_change"), ...runFields }),
  Schema.Struct({
    status: Schema.Literal("not_saved"),
    ...runFields,
    cause: Schema.Literals(styleNotSavedCauses),
    reason: Schema.String,
  }),
  Schema.Struct({
    status: Schema.Literal("already_ran"),
    ...runFields,
    note: Schema.String,
  }),
]);

export type StyleLearningOutput = typeof StyleLearningOutputSchema.Type;
