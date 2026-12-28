import { Schema } from "effect";

export const OnboardingTopicSchema = Schema.Literals([
  "rhythm",
  "goals_habits",
  "services",
]);

export const OnboardingOutcomeSchema = Schema.Literals(["answered", "skipped"]);
