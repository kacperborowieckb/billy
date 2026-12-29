import { Option, Schema } from "effect";

import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";

export const fakeProposalPrefix = "propose page: ";

export const fakeNoteProposalPrefix = "propose page from note: ";

const FoundNoteTextsSchema = Schema.fromJsonString(
  Schema.Struct({
    notes: Schema.Array(Schema.Struct({ text: Schema.String })),
  })
);

const decodeFoundNoteTexts = Schema.decodeUnknownOption(FoundNoteTextsSchema);

export const fakeProposalMessage = (
  prompt: string,
  toolResult: string | undefined
) => {
  const title = prompt.slice(fakeProposalPrefix.length);
  return toolResult === undefined
    ? {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call-proposal-1",
            type: "function",
            function: {
              name: "call_mcp_tool",
              arguments: JSON.stringify({
                connection: testMcpCatalogId,
                tool: "create_page",
                arguments: { title },
              }),
            },
          },
        ],
      }
    : {
        role: "assistant",
        content: `I can create the page ${title}, tap Approve.`,
      };
};

export const fakeNoteProposalMessage = (
  prompt: string,
  toolResult: string | undefined
) => {
  if (toolResult === undefined) {
    return {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "call-note-proposal-search",
          type: "function",
          function: {
            name: notesToolName,
            arguments: JSON.stringify({
              op: "search",
              query: prompt.slice(fakeNoteProposalPrefix.length),
            }),
          },
        },
      ],
    };
  }
  const found = decodeFoundNoteTexts(toolResult);
  const [note] = Option.isSome(found) ? found.value.notes : [];
  return note === undefined
    ? { role: "assistant", content: "I asked you to approve the page." }
    : fakeProposalMessage(`${fakeProposalPrefix}${note.text}`, undefined);
};
