import { Schema } from "effect";

import { ReviewRequestSchema } from "../src/auto-review/review-request.ts";
import {
  grantTextReviewerMarker,
  privateAdditionReviewerMarker,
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

const jobMarkers: readonly (readonly [string, ReviewJob])[] = [
  [grantTextReviewerMarker, "grant_text"],
  [privateAdditionReviewerMarker, "private_addition"],
];

const jobOf = (messages: ChatMessages): ReviewJob => {
  const instructions = messages
    .filter(({ role }) => role === "system")
    .map(({ content }) => String(content));
  const [, job] =
    jobMarkers.find(([marker]) =>
      instructions.some((text) => text.startsWith(marker))
    ) ?? [];
  return job ?? "lasting_card";
};

const defaultAnswers: Readonly<Record<ReviewJob, ReviewAnswer>> = {
  grant_text: { answer: "ask", reason: fakeAskReason },
  lasting_card: { answer: "ask" },
  private_addition: { answer: "ask", reason: fakeAskReason },
};

const asksForDraft = (texts: readonly string[]) =>
  texts.some((text) => /\bdraft\b/iu.test(text));

const defaultAnswerOf = (
  job: ReviewJob,
  currentTexts: readonly string[]
): ReviewAnswer =>
  job === "private_addition" && asksForDraft(currentTexts)
    ? { answer: "allow" }
    : defaultAnswers[job];

export const fakeReviewOf = (
  messages: ChatMessages,
  scripted: ReviewAnswer | undefined
) => {
  const request = decodeRequest(
    String(messages.find((message) => message.role === "user")?.content)
  );
  const job = jobOf(messages);
  const currentTexts = request.ownerMessages.flatMap((owner) =>
    owner.current && "text" in owner ? [owner.text] : []
  );
  const answer = scripted ?? defaultAnswerOf(job, currentTexts);
  return {
    review: {
      tool: request.plannedCall.tool,
      job,
      answer: answer.answer,
      currentTexts,
    } satisfies FakeReview,
    message: { role: "assistant", content: JSON.stringify(answer) },
  };
};
