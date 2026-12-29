import { connectionsToolName } from "../src/mcp/connections-tool-names.ts";
import {
  fakeConnectPhoneMessage,
  isFakeConnectPhoneMessage,
} from "./fake-connect-phone.ts";

export const fakeConnectPrefix = "connect: ";

export const isFakeConnectMessage = (ownerText: string) =>
  ownerText.startsWith(fakeConnectPrefix) ||
  isFakeConnectPhoneMessage(ownerText);

export const fakeConnectMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  if (isFakeConnectPhoneMessage(ownerText)) {
    return fakeConnectPhoneMessage(ownerText, toolResult);
  }
  return toolResult === undefined
    ? {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call-connect-1",
            type: "function",
            function: {
              name: connectionsToolName,
              arguments: JSON.stringify({
                op: "connect",
                connection: ownerText.slice(fakeConnectPrefix.length).trim(),
              }),
            },
          },
        ],
      }
    : { role: "assistant", content: `Connect result: ${toolResult}` };
};
