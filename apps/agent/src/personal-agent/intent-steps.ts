import type { ModelMessage } from "ai";

import { scriptCallIdOfIntent } from "../code-mode/script-intents.ts";

const callIdsOf = (message: ModelMessage): readonly string[] =>
  (message.role === "assistant" || message.role === "tool") &&
  typeof message.content !== "string"
    ? message.content.flatMap((part) =>
        part.type === "tool-call" || part.type === "tool-result"
          ? [part.toolCallId]
          : []
      )
    : [];

const resultIdsOf = (message: ModelMessage): readonly string[] =>
  message.role === "tool"
    ? message.content.flatMap((part) =>
        part.type === "tool-result" ? [part.toolCallId] : []
      )
    : [];

const intentMessagesByScriptCall = (
  recorded: readonly ModelMessage[],
  held: ReadonlySet<string>
) => {
  const byScriptCall = new Map<string, ModelMessage[]>();
  for (const message of recorded) {
    const [callId, ...others] = callIdsOf(message);
    const scriptCallId =
      callId === undefined ? undefined : scriptCallIdOfIntent(callId);
    if (
      callId !== undefined &&
      others.length === 0 &&
      scriptCallId !== undefined &&
      !held.has(callId)
    ) {
      byScriptCall.set(scriptCallId, [
        ...(byScriptCall.get(scriptCallId) ?? []),
        message,
      ]);
    }
  }
  return byScriptCall;
};

export const withIntentCalls = (
  messages: readonly ModelMessage[],
  recorded: readonly ModelMessage[],
  earlier: readonly ModelMessage[]
): readonly ModelMessage[] => {
  const held = new Set([...earlier, ...messages].flatMap(callIdsOf));
  const intents = intentMessagesByScriptCall(recorded, held);
  const placed = messages.flatMap((message) => {
    const following = resultIdsOf(message).flatMap((callId) => {
      const intentMessages = intents.get(callId) ?? [];
      intents.delete(callId);
      return intentMessages;
    });
    return [message, ...following];
  });
  return [...placed, ...[...intents.values()].flat()];
};
