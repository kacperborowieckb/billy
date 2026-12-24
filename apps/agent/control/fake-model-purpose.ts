import { isFakeCompactionRequest } from "./fake-compaction.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";
import { isFakeExtractionRequest } from "./fake-extraction.ts";
import {
  isFakeGoalChoiceRequest,
  isFakeGoalJobRequest,
} from "./fake-goal-job.ts";
import { isFakeGoalReviewRequest } from "./fake-goal-review.ts";
import { isFakeHabitReviewRequest } from "./fake-habit-review.ts";
import { fakeJudgeModel } from "./fake-judge.ts";
import { isFakeMemoryReviewRequest } from "./fake-memory-review.ts";
import type { FakeModelPurpose } from "./fake-model-call.ts";
import {
  isFakeGoalHelpReviewRequest,
  isFakeOutcomeReviewRequest,
} from "./fake-outcome-review.ts";
import { isFakePageLookRequest } from "./fake-page-look.ts";
import { isFakePlanningRequest } from "./fake-planned-job.ts";
import { isFakeQuietLookRequest } from "./fake-quiet-look.ts";
import { isFakeReminderCheckRequest } from "./fake-reminder-check.ts";
import { isFakeReviewRequest } from "./fake-reviewer.ts";
import { isFakeStyleWriterRequest } from "./fake-style-writer.ts";

type Completion = typeof ChatCompletionBodySchema.Type;

export const purposeOf = ({
  model,
  messages,
}: Completion): FakeModelPurpose => {
  if (isFakePageLookRequest(messages)) {
    return "page-look";
  }
  if (isFakeExtractionRequest(messages)) {
    return "extraction";
  }
  if (isFakeReviewRequest(messages)) {
    return "review";
  }
  if (isFakeStyleWriterRequest(messages)) {
    return "style-writer";
  }
  if (isFakeMemoryReviewRequest(messages)) {
    return "memory-review";
  }
  if (isFakeOutcomeReviewRequest(messages)) {
    return "outcome-review";
  }
  if (isFakeGoalHelpReviewRequest(messages)) {
    return "goal-help-review";
  }
  if (isFakeHabitReviewRequest(messages)) {
    return "habit-review";
  }
  if (isFakeGoalReviewRequest(messages)) {
    return "goal-review";
  }
  if (isFakeReminderCheckRequest(messages)) {
    return "reminder-check";
  }
  if (isFakeQuietLookRequest(messages)) {
    return "quiet-look";
  }
  if (isFakePlanningRequest(messages)) {
    return "job-planning";
  }
  if (isFakeGoalChoiceRequest(messages)) {
    return "goal-choice";
  }
  if (isFakeGoalJobRequest(messages)) {
    return "goal-job";
  }
  if (model === fakeJudgeModel) {
    return "judge";
  }
  return isFakeCompactionRequest(messages) ? "compaction" : "turn";
};
