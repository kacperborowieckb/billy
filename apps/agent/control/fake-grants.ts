import { listGrantsToolName } from "../src/approval/list-grants-tool-name.ts";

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
            function: { name: listGrantsToolName, arguments: "{}" },
          },
        ],
      }
    : { role: "assistant", content: "Here is what I do without asking." };
