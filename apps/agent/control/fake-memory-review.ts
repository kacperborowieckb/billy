import { Schema } from "effect";

import { memoryReviewMarker } from "../src/night-review/memory-review-instructions.ts";
import { MemoryReviewRequestSchema } from "../src/night-review/memory-review-request.ts";
import type { SaveFact } from "../src/night-review/save-fact-change.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

export const fakePassingFactPrefix = "by the way: ";

export const isFakeMemoryReviewRequest = (messages: ChatMessages) =>
  messages.some(
    (message) =>
      message.role === "system" &&
      String(message.content).startsWith(memoryReviewMarker)
  );

const decodeRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(MemoryReviewRequestSchema)
);

export const fakeMemoryReviewMessage = (messages: ChatMessages) => {
  const request = decodeRequest(
    String(messages.find((message) => message.role === "user")?.content)
  );
  const changes = request.ownerMessages
    .filter(({ text }) => text.startsWith(fakePassingFactPrefix))
    .map(({ id, text }): SaveFact => ({
      kind: "save",
      fact: text.slice(fakePassingFactPrefix.length),
      message: id,
    }));
  return { role: "assistant", content: JSON.stringify({ changes }) };
};
