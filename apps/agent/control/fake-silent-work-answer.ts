import type { ChatCompletionBodySchema } from "./fake-completion.ts";
import { fakeGoalChoiceMessage, fakeGoalJobMessage } from "./fake-goal-job.ts";
import { fakeGoalReviewMessage } from "./fake-goal-review.ts";
import { fakeHabitReviewMessage } from "./fake-habit-review.ts";
import { fakeMemoryReviewMessage } from "./fake-memory-review.ts";
import type { FakeModelPurpose } from "./fake-model-call.ts";
import {
  fakeGoalHelpReviewMessage,
  fakeOutcomeReviewMessage,
} from "./fake-outcome-review.ts";
import { fakePageLookMessage } from "./fake-page-look.ts";
import { fakePlanningMessage } from "./fake-planned-job.ts";
import { fakeQuietLookMessage } from "./fake-quiet-look.ts";
import { fakeReminderCheckMessage } from "./fake-reminder-check.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

interface SilentWorkAnswer {
  readonly role: string;
  readonly content: string | null;
}

const silentWorkAnswers: Partial<
  Record<FakeModelPurpose, (messages: ChatMessages) => SilentWorkAnswer>
> = {
  "memory-review": fakeMemoryReviewMessage,
  "outcome-review": fakeOutcomeReviewMessage,
  "goal-help-review": fakeGoalHelpReviewMessage,
  "habit-review": fakeHabitReviewMessage,
  "goal-review": fakeGoalReviewMessage,
  "quiet-look": fakeQuietLookMessage,
  "job-planning": fakePlanningMessage,
  "goal-choice": fakeGoalChoiceMessage,
  "goal-job": fakeGoalJobMessage,
  "reminder-check": fakeReminderCheckMessage,
  "page-look": fakePageLookMessage,
};

export const silentWorkAnswerOf = (
  purpose: FakeModelPurpose,
  messages: ChatMessages
) => silentWorkAnswers[purpose]?.(messages);
