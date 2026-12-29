import { grantsToolName } from "../src/approval/grants-tool-names.ts";

export const fakeListGrantsRequest = "what can you do without asking me?";

export const isFakeListGrantsRequest = (ownerText: string) =>
  ownerText === fakeListGrantsRequest;

export const fakeListGrantsMessage = (toolResult: string | undefined) =>
  toolResult === undefined
    ? {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call-list-grants",
            type: "function",
            function: {
              name: grantsToolName,
              arguments: JSON.stringify({ op: "list" }),
            },
          },
        ],
      }
    : { role: "assistant", content: "Here is what I do without asking." };
