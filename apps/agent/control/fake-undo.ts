import { Option, Schema } from "effect";

export const fakeUndoRequest = "undo that";

const itemIdPattern = /^- (?<itemId>u\d+): /mu;

const UndoResultSchema = Schema.fromJsonString(
  Schema.Struct({ putBack: Schema.String })
);

const decodeUndoResult = Schema.decodeUnknownOption(UndoResultSchema);

export const isFakeUndoRequest = (ownerText: string) =>
  ownerText === fakeUndoRequest;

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
    : {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: `call-undo-${itemId}`,
            type: "function",
            function: {
              name: "undo_receipt_item",
              arguments: JSON.stringify({ itemId }),
            },
          },
        ],
      };
};
