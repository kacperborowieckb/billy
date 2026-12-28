import type { ModelMessage } from "ai";
import { Option, Predicate, Schema } from "effect";

import {
  EarlierIdentityPresetSchema,
  presetOfEarlierPreset,
} from "../preferences/identity-preset.ts";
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

const decodeEarlierPresetInput = Schema.decodeUnknownOption(
  Schema.Struct({
    op: Schema.Literal("identity_preset" satisfies SettingOp),
    preset: EarlierIdentityPresetSchema,
  })
);

const withCurrentPreset = (input: unknown) =>
  decodeEarlierPresetInput(input).pipe(
    Option.map(({ op, preset }): unknown => ({
      op,
      preset: presetOfEarlierPreset[preset],
    })),
    Option.getOrElse(() => input)
  );

export const currentInputOf = (toolName: string, input: unknown) => {
  if (toolName === settingsToolName) {
    return withCurrentPreset(input);
  }
  const op = opOfEarlierTool.get(toolName);
  return op === undefined
    ? input
    : withCurrentPreset({
        op,
        ...(Predicate.isObject(input) ? input : {}),
      });
};

export const withCurrentCall = <
  Stored extends { readonly toolName: string; readonly frozenInput: unknown },
>(
  stored: Stored
): Stored => ({
  ...stored,
  toolName: currentToolNameOf(stored.toolName),
  frozenInput: currentInputOf(stored.toolName, stored.frozenInput),
});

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
