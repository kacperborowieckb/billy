import { connectPhoneToolName } from "../src/pairing/connect-phone-tool-name.ts";

export const fakeConnectPhoneText = "connect phone";

export const isFakeConnectPhoneMessage = (ownerText: string) =>
  ownerText.trim() === fakeConnectPhoneText;

export const fakeConnectPhoneMessage = (toolResult: string | undefined) =>
  toolResult === undefined
    ? {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call-connect-phone-1",
            type: "function",
            function: { name: connectPhoneToolName, arguments: "{}" },
          },
        ],
      }
    : { role: "assistant", content: `Connect phone result: ${toolResult}` };
