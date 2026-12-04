import { Schema } from "effect";

export const onboardingTopics = ["rhythm", "goals_habits", "services"] as const;

export const OnboardingTopicSchema = Schema.Literals(onboardingTopics);

export type OnboardingTopic = typeof OnboardingTopicSchema.Type;

export const onboardingOutcomes = ["answered", "skipped"] as const;

export const OnboardingOutcomeSchema = Schema.Literals(onboardingOutcomes);

export type OnboardingOutcome = typeof OnboardingOutcomeSchema.Type;

export const conversationTopics: readonly OnboardingTopic[] = ["rhythm"];

export const briefTopics: readonly OnboardingTopic[] = [
  "goals_habits",
  "services",
];
