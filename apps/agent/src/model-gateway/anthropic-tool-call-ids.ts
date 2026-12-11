import type { LanguageModelMiddleware } from "ai";

const notAnthropicToolCallIdCharacter = /[^\w-]/gu;

export const anthropicToolCallIdOf = (toolCallId: string) =>
  toolCallId.replaceAll(notAnthropicToolCallIdCharacter, "_");

const withAnthropicToolCallId = <Part extends object>(part: Part): Part =>
  "toolCallId" in part && typeof part.toolCallId === "string"
    ? { ...part, toolCallId: anthropicToolCallIdOf(part.toolCallId) }
    : part;

type Prompt = Parameters<
  NonNullable<LanguageModelMiddleware["transformParams"]>
>[0]["params"]["prompt"];

const withAnthropicToolCallIds = (prompt: Prompt): Prompt =>
  prompt.map((message) =>
    message.role === "system"
      ? message
      : ({
          ...message,
          content: message.content.map(withAnthropicToolCallId),
        } as typeof message)
  );

export const anthropicToolCallIds: LanguageModelMiddleware = {
  transformParams: ({ params }) =>
    Promise.resolve({
      ...params,
      prompt: withAnthropicToolCallIds(params.prompt),
    }),
};
