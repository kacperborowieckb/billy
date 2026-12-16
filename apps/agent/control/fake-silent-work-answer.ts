import type { ChatCompletionBodySchema } from "./fake-completion.ts";
import {
  fakeGoalJobMessage,
  fakeResearchPickMessage,
} from "./fake-goal-job.ts";
import { fakeGoalReviewMessage } from "./fake-goal-review.ts";
import { fakeHabitReviewMessage } from "./fake-habit-review.ts";
import { fakeMemoryReviewMessage } from "./fake-memory-review.ts";
import type { FakeModelPurpose } from "./fake-model-call.ts";
import {
  fakeGoalHelpReviewMessage,
  fakeOutcomeReviewMessage,
} from "./fake-outcome-review.ts";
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
  "research-pick": fakeResearchPickMessage,
  "goal-job": fakeGoalJobMessage,
  "reminder-check": fakeReminderCheckMessage,
};

export const silentWorkAnswerOf = (
  purpose: FakeModelPurpose,
  messages: ChatMessages
) => silentWorkAnswers[purpose]?.(messages);
