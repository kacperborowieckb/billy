import { Schema } from "effect";

import { PlanNotesSchema, PlanTextSchema } from "./goal-plan.ts";

const ListSchema = Schema.Array(Schema.Unknown).pipe(Schema.optionalKey);

export const decodeGoalReviewAnswer = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      newPlans: ListSchema,
      sameGoals: ListSchema,
      reached: ListSchema,
    })
  )
);

const ProposedPlanSchema = Schema.Struct({
  source: Schema.String,
  goal: PlanTextSchema,
  ...PlanNotesSchema.fields,
  routine: Schema.optionalKey(Schema.String),
});

export type ProposedPlan = typeof ProposedPlanSchema.Type;

export const decodeProposedPlan =
  Schema.decodeUnknownOption(ProposedPlanSchema);

const SameGoalSchema = Schema.Struct({
  source: Schema.String,
  plan: Schema.String,
});

export type SameGoal = typeof SameGoalSchema.Type;

export const decodeSameGoal = Schema.decodeUnknownOption(SameGoalSchema);

const ReachedGoalSchema = Schema.Struct({
  plan: Schema.String,
  evidence: Schema.String,
});

export type ReachedGoal = typeof ReachedGoalSchema.Type;

export const decodeReachedGoal = Schema.decodeUnknownOption(ReachedGoalSchema);
