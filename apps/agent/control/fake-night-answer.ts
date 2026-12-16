import type { ChatCompletionBodySchema } from "./fake-completion.ts";
import { fakeGoalReviewMessage } from "./fake-goal-review.ts";
import { fakeHabitReviewMessage } from "./fake-habit-review.ts";
import { fakeMemoryReviewMessage } from "./fake-memory-review.ts";
import type { FakeModelPurpose } from "./fake-model-call.ts";
import { fakeOutcomeReviewMessage } from "./fake-outcome-review.ts";
import { fakeReminderCheckMessage } from "./fake-reminder-check.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

interface NightAnswer {
  readonly role: string;
  readonly content: string;
}

const nightAnswers: Partial<
  Record<FakeModelPurpose, (messages: ChatMessages) => NightAnswer>
> = {
  "memory-review": fakeMemoryReviewMessage,
  "outcome-review": fakeOutcomeReviewMessage,
  "habit-review": fakeHabitReviewMessage,
  "goal-review": fakeGoalReviewMessage,
  "reminder-check": fakeReminderCheckMessage,
};

export const nightAnswerOf = (
  purpose: FakeModelPurpose,
  messages: ChatMessages
) => nightAnswers[purpose]?.(messages);
