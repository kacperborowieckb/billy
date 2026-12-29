import { Option, Schema } from "effect";

import { filesToolName } from "../src/file/file-tool-names.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { fakeRecallMessage, fakeRecallPrefix } from "./fake-recall.ts";

export const fakeForgetPrefix = "forget: ";

export const fakeForgetFilePrefix = "forget file: ";

const FoundNotesSchema = Schema.fromJsonString(
  Schema.Struct({
    notes: Schema.Array(Schema.Struct({ noteId: Schema.String })),
  })
);

const decodeFoundNotes = Schema.decodeUnknownOption(FoundNotesSchema);

const FoundFilesSchema = Schema.fromJsonString(
  Schema.Struct({
    files: Schema.Array(Schema.Struct({ fileId: Schema.String })),
  })
);

const decodeFoundFiles = Schema.decodeUnknownOption(FoundFilesSchema);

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
    return toolCall(notesToolName, {
      op: "search",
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

const previewReply = (toolResult: string) => ({
  role: "assistant",
  content: toolResult.includes("preview_waits_for_tap")
    ? "Preview ready, tap Approve to delete."
    : `Sorry, no preview: ${toolResult}`,
});

export const fakeForgetFileMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  if (toolResult === undefined) {
    return toolCall(filesToolName, {
      op: "find",
      query: ownerText.slice(fakeForgetFilePrefix.length),
    });
  }
  const found = decodeFoundFiles(toolResult);
  if (Option.isNone(found)) {
    return previewReply(toolResult);
  }
  const [best] = found.value.files;
  return best === undefined
    ? { role: "assistant", content: "I found no File." }
    : toolCall("forget_preview", {
        noteIds: [],
        profileEntryIds: [],
        fileIds: [best.fileId],
      });
};

export const isFakeRecallOrForget = (request: string) =>
  request.startsWith(fakeRecallPrefix) ||
  request.startsWith(fakeForgetPrefix) ||
  request.startsWith(fakeForgetFilePrefix);

export const fakeRecallOrForgetMessage = (
  request: string,
  toolResult: string | undefined
) => {
  if (request.startsWith(fakeForgetFilePrefix)) {
    return fakeForgetFileMessage(request, toolResult);
  }
  return request.startsWith(fakeForgetPrefix)
    ? fakeForgetMessage(request, toolResult)
    : fakeRecallMessage(request, toolResult);
};
