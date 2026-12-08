import { Schema } from "effect";

import { ReviewRequestSchema } from "../src/auto-review/review-request.ts";
import {
  grantTextReviewerMarker,
  reviewerMarker,
} from "../src/auto-review/reviewer-instructions.ts";
import type { ReviewAnswer } from "../src/auto-review/reviewer.ts";
import type { ReviewJob } from "../src/personal-agent/storage-values.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

export interface FakeReview {
  readonly tool: string;
  readonly job: ReviewJob;
  readonly answer: ReviewAnswer["answer"];
  readonly currentTexts: readonly string[];
}

export const fakeAskReason = "Your messages do not ask for this change.";

export const scriptedReviewChoices = ["allow", "ask", "refuse"] as const;

export const scriptedReviewOf = (
  answer: (typeof scriptedReviewChoices)[number]
): ReviewAnswer =>
  answer === "allow" ? { answer } : { answer, reason: fakeAskReason };

export const isFakeReviewRequest = (messages: ChatMessages) =>
  messages.some(
    (message) =>
      message.role === "system" &&
      String(message.content).startsWith(reviewerMarker)
  );

const decodeRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(ReviewRequestSchema)
);

const jobOf = (messages: ChatMessages): ReviewJob =>
  messages.some(
    (message) =>
      message.role === "system" &&
      String(message.content).startsWith(grantTextReviewerMarker)
  )
    ? "grant_text"
    : "lasting_card";

const defaultAnswers: Readonly<Record<ReviewJob, ReviewAnswer>> = {
  grant_text: { answer: "ask", reason: fakeAskReason },
  lasting_card: { answer: "ask" },
};

export const fakeReviewOf = (
  messages: ChatMessages,
  scripted: ReviewAnswer | undefined
) => {
  const request = decodeRequest(
    String(messages.find((message) => message.role === "user")?.content)
  );
  const job = jobOf(messages);
  const answer = scripted ?? defaultAnswers[job];
  return {
    review: {
      tool: request.plannedCall.tool,
      job,
      answer: answer.answer,
      currentTexts: request.ownerMessages.flatMap((owner) =>
        owner.current && "text" in owner ? [owner.text] : []
      ),
    } satisfies FakeReview,
    message: { role: "assistant", content: JSON.stringify(answer) },
  };
};
