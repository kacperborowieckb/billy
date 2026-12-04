import { Option, Schema } from "effect";

import { fakeRecallMessage, fakeRecallPrefix } from "./fake-recall.ts";

export const fakeForgetPrefix = "forget: ";

const FoundNotesSchema = Schema.fromJsonString(
  Schema.Struct({
    notes: Schema.Array(Schema.Struct({ noteId: Schema.String })),
  })
);

const decodeFoundNotes = Schema.decodeUnknownOption(FoundNotesSchema);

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

export const fakeForgetMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  if (toolResult === undefined) {
    return toolCall("search_notes", {
      query: ownerText.slice(fakeForgetPrefix.length),
    });
  }
  const found = decodeFoundNotes(toolResult);
  if (Option.isSome(found)) {
    return found.value.notes.length === 0
      ? { role: "assistant", content: "I do not know." }
      : toolCall("forget_preview", {
          noteIds: found.value.notes.map(({ noteId }) => noteId),
          profileEntryIds: [],
        });
  }
  return {
    role: "assistant",
    content: toolResult.includes("preview_waits_for_tap")
      ? "Preview ready, tap Approve to delete."
      : `Sorry, no preview: ${toolResult}`,
  };
};

export const isFakeRecallOrForget = (request: string) =>
  request.startsWith(fakeRecallPrefix) || request.startsWith(fakeForgetPrefix);

export const fakeRecallOrForgetMessage = (
  request: string,
  toolResult: string | undefined
) =>
  request.startsWith(fakeForgetPrefix)
    ? fakeForgetMessage(request, toolResult)
    : fakeRecallMessage(request, toolResult);
