import { Schema } from "effect";

import { goalHelpReviewMarker } from "../src/night-review/goal-help-review-marker.ts";
import { GoalHelpReviewRequestSchema } from "../src/night-review/goal-help-review-request.ts";
import type { ReviewedGoalHelp } from "../src/night-review/goal-help-review-request.ts";
import { outcomeReviewMarker } from "../src/night-review/outcome-review-marker.ts";
import { OutcomeReviewRequestSchema } from "../src/night-review/outcome-review-request.ts";
import type { ReviewedProactiveMessage } from "../src/night-review/outcome-review-request.ts";
import type { OutcomeLabel } from "../src/personal-agent/storage-values.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

const hasMarker = (messages: ChatMessages, marker: string) =>
  messages.some(
    (message) =>
      message.role === "system" && String(message.content).startsWith(marker)
  );

export const isFakeOutcomeReviewRequest = (messages: ChatMessages) =>
  hasMarker(messages, outcomeReviewMarker);

export const isFakeGoalHelpReviewRequest = (messages: ChatMessages) =>
  hasMarker(messages, goalHelpReviewMarker);

const decodeRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(OutcomeReviewRequestSchema)
);

const decodeHelpRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(GoalHelpReviewRequestSchema)
);

const userTextOf = (messages: ChatMessages) =>
  String(messages.find((message) => message.role === "user")?.content);

const fakeLabelOf = ({
  nextOwnerMessages,
}: Pick<ReviewedProactiveMessage, "nextOwnerMessages">): OutcomeLabel => {
  const answers = nextOwnerMessages
    .map(({ text }) => text.toLowerCase())
    .join("\n");
  if (answers.includes("stop")) {
    return "not_useful";
  }
  return answers.includes("thanks") ? "useful" : "unclear";
};

export const fakeOutcomeReviewMessage = (messages: ChatMessages) => {
  const { proactiveMessage } = decodeRequest(userTextOf(messages));
  const answer = {
    message: proactiveMessage.id,
    label: fakeLabelOf(proactiveMessage),
  };
  return { role: "assistant", content: JSON.stringify(answer) };
};

const fakeHelpLabelOf = (help: ReviewedGoalHelp): OutcomeLabel => {
  if (help.tapped === undefined) {
    return fakeLabelOf(help);
  }
  return help.tapped === "Not now" || help.tapped === "No"
    ? "not_useful"
    : "useful";
};

export const fakeGoalHelpReviewMessage = (messages: ChatMessages) => {
  const { help } = decodeHelpRequest(userTextOf(messages));
  const answer = { message: help.id, label: fakeHelpLabelOf(help) };
  return { role: "assistant", content: JSON.stringify(answer) };
};
