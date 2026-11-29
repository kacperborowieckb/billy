import { connectMcpServerToolName } from "../src/mcp/mcp-tool-names.ts";

export const fakeConnectPrefix = "connect: ";

export const isFakeConnectMessage = (ownerText: string) =>
  ownerText.startsWith(fakeConnectPrefix);

export const fakeConnectMessage = (
  ownerText: string,
  toolResult: string | undefined
) =>
  toolResult === undefined
    ? {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call-connect-1",
            type: "function",
            function: {
              name: connectMcpServerToolName,
              arguments: JSON.stringify({
                connection: ownerText.slice(fakeConnectPrefix.length).trim(),
              }),
            },
          },
        ],
      }
    : { role: "assistant", content: `Connect result: ${toolResult}` };
