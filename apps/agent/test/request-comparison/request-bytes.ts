import { generateText, jsonSchema, tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";

import { messagesReadOnce } from "../../src/model-gateway/messages-read-once.ts";
import type { ModelRequest } from "../../src/model-gateway/model-gateway.ts";
import type { ReplayedRequest } from "../../src/tracing/trace-replay.ts";

export type ProviderCall = Pick<
  MockLanguageModelV4["doGenerateCalls"][number],
  "maxOutputTokens" | "prompt" | "providerOptions" | "tools"
>;

export const requestParts = [
  "system",
  "tool_definitions",
  "messages",
  "limits",
] as const;

export interface RequestBytes {
  readonly system: string;
  readonly tool_definitions: string;
  readonly messages: string;
  readonly limits: string;
}

export const requestBytesOf = ({
  prompt,
  tools,
  maxOutputTokens,
  providerOptions = {},
}: ProviderCall): RequestBytes => ({
  system: JSON.stringify(prompt.filter(({ role }) => role === "system")),
  tool_definitions: JSON.stringify(tools ?? []),
  messages: JSON.stringify(prompt.filter(({ role }) => role !== "system")),
  limits: JSON.stringify({ maxOutputTokens, providerOptions }),
});

const unusedAnswer = {
  content: [{ type: "text" as const, text: "unused" }],
  finishReason: { unified: "stop" as const, raw: "stop" },
  usage: {
    inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 0, text: 0, reasoning: 0 },
  },
  warnings: [],
};

export const bytesWhenSentAgain = async ({
  system,
  toolDefinitions,
  messages,
  maxOutputTokens,
  messagesReadOnce: isReadOnce,
}: ReplayedRequest &
  Pick<ModelRequest, "maxOutputTokens" | "messagesReadOnce">) => {
  const provider = new MockLanguageModelV4({
    doGenerate: () => Promise.resolve(unusedAnswer),
  });
  await generateText({
    model: provider,
    system,
    messages: [...messages],
    ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }),
    ...(isReadOnce === true ? { providerOptions: messagesReadOnce } : {}),
    tools: Object.fromEntries(
      toolDefinitions.map(({ name, description, inputSchema, deferred }) => [
        name,
        tool({
          description,
          inputSchema: jsonSchema(inputSchema),
          ...(deferred === true
            ? { providerOptions: { anthropic: { deferLoading: true } } }
            : {}),
        }),
      ])
    ),
  });
  const [call] = provider.doGenerateCalls;
  if (call === undefined) {
    throw new Error("The stored request was not sent again");
  }
  return requestBytesOf(call);
};
