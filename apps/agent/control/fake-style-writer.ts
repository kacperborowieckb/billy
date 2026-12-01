import { Schema } from "effect";

import type { StyleChange } from "../src/profile/style-change.ts";
import { styleWriterMarker } from "../src/style-writer/style-writer-instructions.ts";
import { StyleWriterRequestSchema } from "../src/style-writer/style-writer-request.ts";
import type { StyleWriterRequest } from "../src/style-writer/style-writer-request.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";
import {
  fakeForgetRulePrefix,
  fakeLearnPrefix,
  fakeStatedRulePrefix,
} from "./fake-style-rule.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

export const isFakeStyleWriterRequest = (messages: ChatMessages) =>
  messages.some(
    (message) =>
      message.role === "system" &&
      String(message.content).startsWith(styleWriterMarker)
  );

const decodeRequest = Schema.decodeUnknownSync(
  Schema.fromJsonString(StyleWriterRequestSchema)
);

const changesFor = (
  text: string,
  { styleRules }: StyleWriterRequest
): readonly StyleChange[] => {
  if (text.startsWith(fakeLearnPrefix)) {
    return [
      {
        action: "add",
        source: "agent",
        text: text.slice(fakeLearnPrefix.length),
      },
    ];
  }
  if (text.startsWith(fakeStatedRulePrefix)) {
    return [
      {
        action: "add",
        source: "owner",
        text: text.slice(fakeStatedRulePrefix.length),
      },
    ];
  }
  if (!text.startsWith(fakeForgetRulePrefix)) {
    return [];
  }
  const wanted = text.slice(fakeForgetRulePrefix.length);
  return styleRules
    .filter((rule) => rule.text === wanted)
    .map(({ id }) => ({ action: "remove", id }));
};

export const fakeStyleWriterMessage = (messages: ChatMessages) => {
  const request = decodeRequest(
    String(messages.find((message) => message.role === "user")?.content)
  );
  const changes = request.ownerMessages
    .filter(({ current }) => current)
    .flatMap(({ text }) => changesFor(text, request));
  return { role: "assistant", content: JSON.stringify({ changes }) };
};
