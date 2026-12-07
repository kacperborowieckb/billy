import { Schema } from "effect";

export const coachingLevels = ["off", "light", "active", "strong"] as const;

export const CoachingLevelSchema = Schema.Literals(coachingLevels);

export type CoachingLevel = typeof CoachingLevelSchema.Type;

export const defaultCoachingLevel: CoachingLevel = "active";

const dailySuggestions: Readonly<Record<CoachingLevel, number>> = {
  off: 0,
  light: 0,
  active: 1,
  strong: 3,
};

export const dailySuggestionsOf = (level: CoachingLevel) =>
  dailySuggestions[level];

export const briefSuggestionsOf = (level: CoachingLevel) =>
  level === "light" ? 1 : 0;

export const sendsEntryNews = (level: CoachingLevel) =>
  level === "active" || level === "strong";

export const getsSundayReview = (level: CoachingLevel) => level !== "off";

export const effectiveLevelOf = (
  ownerLevel: CoachingLevel,
  routineLevel: CoachingLevel | undefined
) => routineLevel ?? ownerLevel;
