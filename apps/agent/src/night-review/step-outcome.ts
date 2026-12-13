import { Schema } from "effect";

import { nightReviewResults } from "./night-review-values.ts";

export const StepOutcomeSchema = Schema.Struct({
  result: Schema.Literals(nightReviewResults),
  inputs: Schema.Int,
  changes: Schema.Record(Schema.String, Schema.Int),
  dropped: Schema.Int,
});

export type StepOutcome = typeof StepOutcomeSchema.Type;

export const outcomeWithoutChanges = (
  result: StepOutcome["result"],
  inputs: number
): StepOutcome => ({ result, inputs, changes: {}, dropped: 0 });

export const changeCountOf = ({ changes }: StepOutcome) =>
  Object.values(changes).reduce((total, count) => total + count, 0);
