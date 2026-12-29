import { Option, Schema } from "effect";

import { changesToolName } from "../src/receipt/changes-tool-names.ts";

export const fakeUndoRequest = "undo that";

const itemIdPattern = /^- (?<itemId>[uo]\d+): /mu;

const UndoResultSchema = Schema.fromJsonString(
  Schema.Struct({ putBack: Schema.String })
);

const decodeUndoResult = Schema.decodeUnknownOption(UndoResultSchema);

export const isFakeUndoRequest = (ownerText: string) =>
  ownerText === fakeUndoRequest;

export const fakeUndoCall = (itemId: string) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: `call-undo-${itemId}`,
      type: "function",
      function: {
        name: changesToolName,
        arguments: JSON.stringify({ op: "undo", itemId }),
      },
    },
  ],
});

export const fakeUndoMessage = (
  toolResult: string | undefined,
  systemText: string
) => {
  if (toolResult !== undefined) {
    return {
      role: "assistant",
      content: Option.match(decodeUndoResult(toolResult), {
        onNone: () => `Could not undo it: ${toolResult}`,
        onSome: ({ putBack }) => `Done, ${putBack}.`,
      }),
    };
  }
  const itemId = itemIdPattern.exec(systemText)?.groups?.["itemId"];
  return itemId === undefined
    ? { role: "assistant", content: "Nothing to undo." }
    : fakeUndoCall(itemId);
};
