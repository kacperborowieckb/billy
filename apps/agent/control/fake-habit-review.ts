import { Schema } from "effect";

import { habitReviewMarker } from "../src/night-review/habit-review-marker.ts";
import { HabitReviewRequestSchema } from "../src/night-review/habit-review-request.ts";
import type { HabitReviewRequest } from "../src/night-review/habit-review-request.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

export const isFakeHabitReviewRequest = (messages: ChatMessages) =>
  messages.some(
    (message) =>
      message.role === "system" &&
      String(message.content).startsWith(habitReviewMarker)
  );

const decodeRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(HabitReviewRequestSchema)
);

const shortestTopicWord = 5;

const withoutMarkerLines = (text: string) =>
  text.split("\n").slice(1, -1).join("\n");

const topicWordsOf = (text: string) =>
  new Set(
    withoutMarkerLines(text)
      .toLowerCase()
      .split(/[^\p{L}]+/u)
      .filter((word) => word.length >= shortestTopicWord)
  );

const areAboutOneTopic = ({ followUps }: HabitReviewRequest) => {
  const [first, ...others] = followUps
    .filter(({ label }) => label === "not_useful")
    .map(({ text = "" }) => topicWordsOf(text));
  return [...(first ?? [])].some((word) =>
    others.every((words) => words.has(word))
  );
};

const fakeHabitAnswerTo = (request: HabitReviewRequest) => {
  const [pattern] = request.patterns;
  const habit = pattern?.allowedHabits[0];
  return pattern === undefined ||
    habit === undefined ||
    areAboutOneTopic(request)
    ? { habit: "no_change" }
    : { pattern: pattern.id, habit };
};

export const fakeHabitReviewMessage = (messages: ChatMessages) => {
  const request = decodeRequest(
    String(messages.find((message) => message.role === "user")?.content)
  );
  return {
    role: "assistant",
    content: JSON.stringify(fakeHabitAnswerTo(request)),
  };
};
