import type { ModelMessage } from "ai";

const reasoningPartTypes: ReadonlySet<string> = new Set([
  "reasoning",
  "reasoning-file",
]);

const withoutReasoningParts = (message: ModelMessage): ModelMessage[] => {
  if (message.role !== "assistant" || typeof message.content === "string") {
    return [message];
  }
  const content = message.content.filter(
    ({ type }) => !reasoningPartTypes.has(type)
  );
  if (content.length === message.content.length) {
    return [message];
  }
  return content.length === 0 ? [] : [{ ...message, content }];
};

export const historyWithoutReasoning = (
  messages: readonly ModelMessage[]
): ModelMessage[] => messages.flatMap(withoutReasoningParts);
