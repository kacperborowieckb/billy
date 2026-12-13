import { Schema } from "effect";

import { outcomeReviewMarker } from "../src/night-review/outcome-review-marker.ts";
import { OutcomeReviewRequestSchema } from "../src/night-review/outcome-review-request.ts";
import type { ReviewedProactiveMessage } from "../src/night-review/outcome-review-request.ts";
import type { OutcomeLabel } from "../src/personal-agent/storage-values.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

export const isFakeOutcomeReviewRequest = (messages: ChatMessages) =>
  messages.some(
    (message) =>
      message.role === "system" &&
      String(message.content).startsWith(outcomeReviewMarker)
  );

const decodeRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(OutcomeReviewRequestSchema)
);

const fakeLabelOf = ({
  nextOwnerMessages,
}: ReviewedProactiveMessage): OutcomeLabel => {
  const answers = nextOwnerMessages
    .map(({ text }) => text.toLowerCase())
    .join("\n");
  if (answers.includes("stop")) {
    return "not_useful";
  }
  return answers.includes("thanks") ? "useful" : "unclear";
};

export const fakeOutcomeReviewMessage = (messages: ChatMessages) => {
  const request = decodeRequest(
    String(messages.find((message) => message.role === "user")?.content)
  );
  const { proactiveMessage } = request;
  const answer = {
    message: proactiveMessage.id,
    label: fakeLabelOf(proactiveMessage),
  };
  return { role: "assistant", content: JSON.stringify(answer) };
};
