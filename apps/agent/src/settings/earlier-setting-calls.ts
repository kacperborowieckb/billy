import type { ModelMessage } from "ai";
import { Predicate } from "effect";

import { settingsToolName } from "./settings-names.ts";
import type { SettingOp } from "./settings-names.ts";

const opOfEarlierTool: ReadonlyMap<string, SettingOp> = new Map([
  ["set_time_zone", "time_zone"],
  ["quiet_hours", "quiet_hours"],
  ["proactive_message_budget", "message_budget"],
  ["set_identity_preset", "identity_preset"],
  ["mute_proactive_message", "mutes"],
]);

export const currentToolNameOf = (toolName: string) =>
  opOfEarlierTool.has(toolName) ? settingsToolName : toolName;

export const currentInputOf = (toolName: string, input: unknown) => {
  const op = opOfEarlierTool.get(toolName);
  return op === undefined
    ? input
    : { op, ...(Predicate.isObject(input) ? input : {}) };
};

export const withCurrentCall = <
  Stored extends { readonly toolName: string; readonly frozenInput: unknown },
>(
  stored: Stored
): Stored =>
  opOfEarlierTool.has(stored.toolName)
    ? {
        ...stored,
        toolName: currentToolNameOf(stored.toolName),
        frozenInput: currentInputOf(stored.toolName, stored.frozenInput),
      }
    : stored;

type AssistantPart = Exclude<
  Extract<ModelMessage, { readonly role: "assistant" }>["content"],
  string
>[number];

const currentAssistantPartOf = (part: AssistantPart): AssistantPart =>
  part.type === "tool-call"
    ? {
        ...part,
        toolName: currentToolNameOf(part.toolName),
        input: currentInputOf(part.toolName, part.input),
      }
    : part;

export const withCurrentCalls = (message: ModelMessage): ModelMessage => {
  if (message.role === "tool") {
    return {
      ...message,
      content: message.content.map((part) =>
        part.type === "tool-result"
          ? { ...part, toolName: currentToolNameOf(part.toolName) }
          : part
      ),
    };
  }
  return message.role === "assistant" && typeof message.content !== "string"
    ? { ...message, content: message.content.map(currentAssistantPartOf) }
    : message;
};
