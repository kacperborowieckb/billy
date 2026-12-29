import { Option, Schema } from "effect";

import { notesToolName } from "../src/notes/notes-tool-names.ts";

export const fakeKeepPrefix = "keep: ";
export const fakeKeepAfterMissPrefix = "keep after miss: ";

const KeptNoteSchema = Schema.fromJsonString(
  Schema.Struct({ noteId: Schema.String, text: Schema.String })
);

const decodeKeptNote = Schema.decodeUnknownOption(KeptNoteSchema);

const forwardedMessageNumber = 1;

const keepCall = (id: string, input: Record<string, unknown>) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id,
      type: "function",
      function: {
        name: notesToolName,
        arguments: JSON.stringify({ op: "add", ...input }),
      },
    },
  ],
});

const keptReply = (toolResult: string) => {
  const kept = decodeKeptNote(toolResult);
  return {
    role: "assistant",
    content: Option.isSome(kept)
      ? `Kept note ${kept.value.noteId}: ${kept.value.text}`
      : "Sorry, I could not keep that.",
  };
};

export const isFakeKeepMessage = (request: string) =>
  request.startsWith(fakeKeepPrefix) ||
  request.startsWith(fakeKeepAfterMissPrefix);

const fakeKeepOnceMessage = (
  ownerText: string,
  toolResult: string | undefined
) =>
  toolResult === undefined
    ? keepCall("call-keep-1", {
        text: ownerText.slice(fakeKeepPrefix.length),
      })
    : keptReply(toolResult);

export const fakeKeepAfterMissMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  const text = ownerText.slice(fakeKeepAfterMissPrefix.length);
  if (toolResult === undefined) {
    return keepCall("call-keep-miss-1", { text });
  }
  return Option.isSome(decodeKeptNote(toolResult))
    ? keptReply(toolResult)
    : keepCall("call-keep-miss-2", { text, message: forwardedMessageNumber });
};

export const fakeKeepMessage = (
  request: string,
  toolResult: string | undefined
) =>
  request.startsWith(fakeKeepAfterMissPrefix)
    ? fakeKeepAfterMissMessage(request, toolResult)
    : fakeKeepOnceMessage(request, toolResult);
