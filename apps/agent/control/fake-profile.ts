import { Option, Schema } from "effect";

export const fakeFactPrefix = "fact: ";

const AddedFactSchema = Schema.fromJsonString(
  Schema.Struct({ text: Schema.String })
);

const decodeAdded = Schema.decodeUnknownOption(AddedFactSchema);

export const isFakeFactMessage = (ownerText: string) =>
  ownerText.startsWith(fakeFactPrefix);

export const fakeFactMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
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
