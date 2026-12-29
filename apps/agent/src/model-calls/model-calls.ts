import {
  grantTextReviewerInstructions,
  lastingCardReviewerInstructions,
  privateAdditionReviewerInstructions,
} from "../auto-review/reviewer-instructions.ts";
import { pageLookTools } from "../billy-page/look-at-page.ts";
import { pageLookSystemText } from "../billy-page/page-look-prompt.ts";
import { documentExtractionInstructions } from "../file/document-extraction-instructions.ts";
import { goalReviewInstructions } from "../goal-plan/goal-review-instructions.ts";
import { goalChoiceInstructions } from "../goal-work/goal-choice-instructions.ts";
import type { ModelTask } from "../model-gateway/model-provider.ts";
import { goalHelpReviewInstructions } from "../night-review/goal-help-review-instructions.ts";
import { habitReviewInstructions } from "../night-review/habit-review-instructions.ts";
import { memoryReviewInstructions } from "../night-review/memory-review-instructions.ts";
import { outcomeReviewInstructions } from "../night-review/outcome-review-instructions.ts";
import { compactionInstructions } from "../personal-agent/compaction-instructions.ts";
import { planningInstructions } from "../planned-job/planning-instructions.ts";
import {
  repeatInstructions,
  topicInstructions,
  weighInstructions,
  workInstructions,
} from "../quiet-look/look-instructions.ts";
import { reminderCheckInstructions } from "../reminder-check/reminder-check-instructions.ts";
import { runFacts } from "../run-tools/run-facts.ts";
import type { RunKind } from "../run-tools/run-facts.ts";
import { styleWriterInstructions } from "../style-writer/style-writer-instructions.ts";
import {
  proactiveCalls,
  replyCalls,
  scheduledTaskCalls,
  triggerCalls,
} from "./conversation-calls.ts";
import { jobCalls } from "./job-calls.ts";
import type { ModelCallKind, ModelCalls } from "./model-call-kind.ts";

const withoutTools = (
  name: string,
  startedBy: string,
  system: string
): ModelCallKind => ({ name, startedBy, systemOf: () => system });

const nightReview = (
  name: string,
  startedBy: string,
  systemOf: ModelCallKind["systemOf"]
): ModelCallKind => ({
  name: `Night Review: ${name}`,
  startedBy: `The Night Review runs once each night. ${startedBy}`,
  run: { kind: "nightReview", facts: runFacts.nightReview },
  systemOf,
});

const quietLookWork = (name: string, kind: RunKind): ModelCallKind => ({
  name: `Quiet Look: ${name}`,
  startedBy: "The look picked a goal and works on it.",
  run: { kind, facts: runFacts[kind] },
  systemOf: () => workInstructions,
});

export const modelCalls: Readonly<Record<ModelTask, ModelCalls>> = {
  reply: replyCalls,
  scheduled_task: scheduledTaskCalls,
  proactive: proactiveCalls,
  trigger: triggerCalls,
  background_job: jobCalls,
  quiet_look: [
    withoutTools(
      "Quiet Look: pick a goal",
      "One of the three looks each day found something new or due.",
      weighInstructions
    ),
    withoutTools(
      "Quiet Look: name the topic",
      "The look picked a goal, and the topic decides if code asks the Owner before a web search.",
      topicInstructions
    ),
    quietLookWork("work", "quietLook"),
    quietLookWork("work without the web", "quietLookWithoutWeb"),
    withoutTools(
      "Quiet Look: compare with earlier help",
      "The look has a result, and earlier help for the goal exists.",
      repeatInstructions
    ),
    withoutTools(
      "Goal job: choose the work",
      "A Quiet Look can start a Background Job for a goal.",
      goalChoiceInstructions
    ),
    withoutTools(
      "Goal job: plan the next one",
      "A Quiet Look or the end of a goal job can plan the next job.",
      planningInstructions
    ),
  ],
  memory_review: [
    nightReview(
      "memory",
      "This call finds changes for the Notes and the Profile.",
      ({ behavior }) => memoryReviewInstructions(behavior)
    ),
  ],
  outcome_review: [
    nightReview(
      "outcomes",
      "This call labels the Proactive Messages that the Owner did not answer.",
      () => outcomeReviewInstructions
    ),
    nightReview(
      "goal help",
      "This call labels the help for goals that the Owner got.",
      () => goalHelpReviewInstructions
    ),
    nightReview(
      "habits",
      "This call decides if the time of the follow-ups is the reason that they help more or less.",
      () => habitReviewInstructions
    ),
  ],
  goal_planning: [
    nightReview(
      "goals",
      "This call writes a plan for each new goal of the Owner.",
      () => goalReviewInstructions
    ),
  ],
  reminder_check: [
    withoutTools(
      "Reminder check",
      "A Reminder comes due soon, and this call checks that it still makes sense.",
      reminderCheckInstructions
    ),
  ],
  compaction: [
    withoutTools(
      "Compaction",
      "The stored conversation is over its token limit after a Turn.",
      compactionInstructions
    ),
  ],
  auto_review: [
    withoutTools(
      "Auto-review: text of a Grant",
      "A Grant would cover a call whose text the model wrote.",
      grantTextReviewerInstructions
    ),
    withoutTools(
      "Auto-review: lasting card",
      "A card would make a lasting change.",
      lastingCardReviewerInstructions
    ),
    withoutTools(
      "Auto-review: private addition",
      "A call adds text to a private place of the Owner.",
      privateAdditionReviewerInstructions
    ),
  ],
  style_writer: [
    {
      name: "Style writer",
      startedBy: "A message of the Owner holds a signal about the style.",
      systemOf: ({ behavior }) => styleWriterInstructions(behavior),
    },
  ],
  page_look: [
    {
      name: "Look at a page",
      startedBy:
        "Billy made or changed a page, and this call looks at its picture.",
      toolsOf: () => pageLookTools,
      systemOf: () => pageLookSystemText,
    },
  ],
  file_extract: [
    withoutTools(
      "Text of a file",
      "The Owner sent a photo or a PDF, or a job reads pages of a PDF. This call runs outside the Model Gateway. A voice message goes to a transcription model that gets no text from code.",
      documentExtractionInstructions
    ),
  ],
  eval_judge: {
    outsideBilly: "Only the Eval runner calls it, so no run of Billy sends it.",
  },
};

export const runKindsWithNoModelCall = [
  "approvedCall",
  "reminder",
  "checkIn",
  "storedScript",
  "messageAfterLook",
  "goneSchedule",
] as const satisfies readonly RunKind[];
