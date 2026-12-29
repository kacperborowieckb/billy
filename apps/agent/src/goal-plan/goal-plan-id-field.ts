import { Schema } from "effect";

export const GoalPlanIdField = Schema.String.pipe(
  Schema.annotate({ description: "The id of the Goal Plan." })
);
