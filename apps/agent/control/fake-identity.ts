import { Option, Schema } from "effect";

import { identityNotPickedLine } from "../src/personal-agent/context-labels.ts";
import {
  identityPresetKeys,
  identityPresetTexts,
} from "../src/preferences/identity-preset.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";

export const fakeVoicePrefix = "voice: ";
export const fakeVoiceQuestion = "voice?";
export const fakeVoiceOffer = "offer voices";

const SetPresetSchema = Schema.fromJsonString(
  Schema.Struct({ preset: Schema.String, voice: Schema.String })
);

export const decodeSetPreset = Schema.decodeUnknownOption(SetPresetSchema);

const presetLine = /The Identity Preset of the Owner: \w+\./u;

export const isFakeIdentityMessage = (ownerText: string) =>
  ownerText.startsWith(fakeVoicePrefix) ||
  ownerText === fakeVoiceQuestion ||
  ownerText === fakeVoiceOffer;

const toolCall = (name: string, input: Record<string, unknown>) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-${name}`,
      type: "function",
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const say = (content: string) => ({ role: "assistant", content });

const identityOf = (instructionsAndContext: string) =>
  [
    presetLine.exec(instructionsAndContext)?.[0] ?? "No Identity Preset.",
    instructionsAndContext.includes(`\n${identityNotPickedLine}\n`)
      ? identityNotPickedLine
      : "An Identity offer is not due.",
  ].join(" ");

const presetChoices = identityPresetKeys.map((preset) => ({
  name: identityPresetTexts[preset].title,
  actions: [
    { tool: settingsToolName, input: { op: "identity_preset", preset } },
  ],
}));

export const fakeIdentityMessage = (
  ownerText: string,
  toolResult: string | undefined,
  instructionsAndContext: string
) => {
  if (ownerText === fakeVoiceQuestion) {
    return say(identityOf(instructionsAndContext));
  }
  if (ownerText === fakeVoiceOffer) {
    return toolResult === undefined
      ? toolCall("make_proposal", { choices: presetChoices })
      : say("Pick how I sound, tap a button.");
  }
  if (toolResult === undefined) {
    return toolCall(settingsToolName, {
      op: "identity_preset",
      preset: ownerText.slice(fakeVoicePrefix.length),
    });
  }
  return say(
    Option.match(decodeSetPreset(toolResult), {
      onNone: () => "Sorry, I could not change how I sound.",
      onSome: ({ preset }) => `Voice set: ${preset}`,
    })
  );
};
