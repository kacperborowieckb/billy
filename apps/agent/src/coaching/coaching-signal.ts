import { Schema } from "effect";

export const newsKinds = [
  "best",
  "streak_milestone",
  "count_milestone",
] as const;

export const suggestionKinds = [
  "target_lower",
  "target_raise",
  "progression",
  "log_time",
  "missed_weekday",
  "trend",
  "pattern",
  "new_metric",
] as const;

export const coachingSignalKinds = [...newsKinds, ...suggestionKinds] as const;

export const CoachingSignalKindSchema = Schema.Literals(coachingSignalKinds);

export type CoachingSignalKind = typeof CoachingSignalKindSchema.Type;

export type NewsKind = (typeof newsKinds)[number];

export type SuggestionKind = (typeof suggestionKinds)[number];

export const onceOnlyKinds: ReadonlySet<CoachingSignalKind> = new Set([
  "new_metric",
]);

export const coolDownDays = 28;

export type SignalNumber = number | string;

export type SignalNumbers = Readonly<Record<string, SignalNumber>>;

export interface SuggestedChange {
  readonly choiceName: string;
  readonly line: string;
  readonly values: Readonly<Record<string, unknown>>;
}

export interface CoachingSignal {
  readonly kind: CoachingSignalKind;
  readonly key: string;
  readonly routineId: string;
  readonly otherRoutineId?: string | undefined;
  readonly numbers: SignalNumbers;
  readonly change?: SuggestedChange | undefined;
}

export const rankOf = (kind: CoachingSignalKind) => {
  const index = (suggestionKinds as readonly CoachingSignalKind[]).indexOf(
    kind
  );
  return index === -1 ? suggestionKinds.length : index;
};
