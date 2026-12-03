import { Option, Schema } from "effect";

import { compactionInstructions } from "../src/personal-agent/compaction-instructions.ts";
import type { ChatCompletionBodySchema } from "./fake-completion.ts";

type ChatMessages = (typeof ChatCompletionBodySchema.Type)["messages"];

const CompactionInputSchema = Schema.Struct({
  summaryTarget: Schema.Number,
  earlierSummary: Schema.NullOr(Schema.String),
  chat: Schema.Array(Schema.Unknown),
});

export type FakeCompactionInput = typeof CompactionInputSchema.Type;

const decodeInput = Schema.decodeUnknownOption(
  Schema.fromJsonString(CompactionInputSchema)
);

const bytesPerSummaryToken = 3;
const summaryStart = "Fake Summary of";

export const isFakeCompactionRequest = (messages: ChatMessages) =>
  messages.some(
    (message) =>
      message.role === "system" && message.content === compactionInstructions
  );

export const fakeCompactionInputOf = (messages: ChatMessages) => {
  const content = messages.findLast(
    (message) => message.role === "user"
  )?.content;
  return typeof content === "string"
    ? decodeInput(content)
    : Option.none<FakeCompactionInput>();
};

const summaryTextOf = (
  input: Option.Option<FakeCompactionInput>,
  summaryTokens: number | undefined
) => {
  const base = `${summaryStart} ${Option.match(input, {
    onNone: () => "an unreadable request",
    onSome: ({ chat }) => `${chat.length} chat messages`,
  })}.`;
  return summaryTokens === undefined
    ? base
    : base.padEnd(summaryTokens * bytesPerSummaryToken, " words");
};

export const fakeCompactionMessage = (
  messages: ChatMessages,
  summaryTokens: number | undefined
) => ({
  role: "assistant",
  content: summaryTextOf(fakeCompactionInputOf(messages), summaryTokens),
});
