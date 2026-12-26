import { Option, Schema } from "effect";

import {
  fakeContactDetailMessage,
  isFakeContactDetailMessage,
} from "./fake-contact-details.ts";

export const fakeFactPrefix = "fact: ";

export const fakeForgetFactPrefix = "forget fact: ";

const profileLine = /^- (?<entryId>\S+) \(\w+, source \w+\): (?<text>.+)$/gmu;

const AddedFactSchema = Schema.fromJsonString(
  Schema.Struct({ text: Schema.String })
);

const decodeAdded = Schema.decodeUnknownOption(AddedFactSchema);

export const isFakeFactMessage = (ownerText: string) =>
  isFakeContactDetailMessage(ownerText) ||
  ownerText.startsWith(fakeFactPrefix) ||
  ownerText.startsWith(fakeForgetFactPrefix);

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

const entryIdWith = (words: string, systemText: string) =>
  [...systemText.matchAll(profileLine)].find(({ groups }) =>
    groups?.["text"]?.includes(words)
  )?.groups?.["entryId"];

const fakeForgetFactMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (toolResult !== undefined) {
    return {
      role: "assistant",
      content: toolResult.includes("preview_waits_for_tap")
        ? "Preview ready, tap Approve to delete."
        : `Sorry, no preview: ${toolResult}`,
    };
  }
  const entryId = entryIdWith(
    ownerText.slice(fakeForgetFactPrefix.length),
    systemText
  );
  return entryId === undefined
    ? { role: "assistant", content: "I found no Profile entry." }
    : toolCall("forget_preview", { noteIds: [], profileEntryIds: [entryId] });
};

export const fakeFactMessage = (
  ownerText: string,
  toolResult: string | undefined,
  systemText: string
) => {
  if (isFakeContactDetailMessage(ownerText)) {
    return fakeContactDetailMessage(ownerText, toolResult);
  }
  if (ownerText.startsWith(fakeForgetFactPrefix)) {
    return fakeForgetFactMessage(ownerText, toolResult, systemText);
  }
  if (toolResult === undefined) {
    return {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "call-fact-1",
          type: "function",
          function: {
            name: "update_profile",
            arguments: JSON.stringify({
              action: "add",
              kind: "fact",
              text: ownerText.slice(fakeFactPrefix.length),
            }),
          },
        },
      ],
    };
  }
  return {
    role: "assistant",
    content: Option.match(decodeAdded(toolResult), {
      onNone: () => `Not kept: ${toolResult}`,
      onSome: ({ text }) => `Kept fact: ${text}`,
    }),
  };
};
