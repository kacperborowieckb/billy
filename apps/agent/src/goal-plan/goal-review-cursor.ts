import { Schema } from "effect";

const GoalReviewCursorSchema = Schema.Struct({
  messages: Schema.Int,
  factsAddedThrough: Schema.String,
  routineNumbersHash: Schema.String,
});

export type GoalReviewCursor = typeof GoalReviewCursorSchema.Type;

export const goalReviewCursorOf = Schema.decodeUnknownSync(
  GoalReviewCursorSchema
);
