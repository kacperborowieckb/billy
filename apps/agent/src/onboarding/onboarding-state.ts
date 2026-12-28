import { Effect } from "effect";

import { Journal } from "../journal/journal.ts";

export const maxOnboardingQuestions = 2;

export interface OnboardingState {
  readonly questionsAsked: number;
  readonly endedByEventId: string | undefined;
}

export const onboardingState = Effect.gen(function* onboardingStateEffect() {
  const journal = yield* Journal;
  const asked = yield* journal.readOfKind("OnboardingQuestionAsked");
  const [ended] = yield* journal.readOfKind("OnboardingEnded");
  return {
    questionsAsked: asked.length,
    endedByEventId: ended?.record.eventId,
  } satisfies OnboardingState;
});

export const isOnboardingOpen = ({
  questionsAsked,
  endedByEventId,
}: OnboardingState) => questionsAsked > 0 && endedByEventId === undefined;
