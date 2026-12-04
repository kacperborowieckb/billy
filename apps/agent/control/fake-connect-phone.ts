import { connectPhoneToolName } from "../src/pairing/connect-phone-tool-name.ts";
import { showDevicesToolName } from "../src/pairing/show-devices-tool-name.ts";

export const fakeConnectPhoneText = "connect phone";

export const fakeShowDevicesText = "show devices";

const fakeButtonTools: Readonly<Record<string, string>> = {
  [fakeConnectPhoneText]: connectPhoneToolName,
  [fakeShowDevicesText]: showDevicesToolName,
};

const fakeButtonToolOf = (ownerText: string) =>
  fakeButtonTools[ownerText.trim()];

export const isFakeConnectPhoneMessage = (ownerText: string) =>
  fakeButtonToolOf(ownerText) !== undefined;

export const fakeConnectPhoneMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  const toolName = fakeButtonToolOf(ownerText) ?? connectPhoneToolName;
  return toolResult === undefined
    ? {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: `call-${toolName}-1`,
            type: "function",
            function: { name: toolName, arguments: "{}" },
          },
        ],
      }
    : { role: "assistant", content: `Button result: ${toolResult}` };
};
