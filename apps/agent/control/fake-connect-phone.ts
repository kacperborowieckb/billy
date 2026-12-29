import { devicesToolName } from "../src/pairing/devices-tool-names.ts";
import type { DeviceOp } from "../src/pairing/devices-tool-names.ts";

export const fakeConnectPhoneText = "connect phone";

export const fakeShowDevicesText = "show devices";

const fakeButtonOps: Readonly<Record<string, DeviceOp>> = {
  [fakeConnectPhoneText]: "connect",
  [fakeShowDevicesText]: "show",
};

const fakeButtonOpOf = (ownerText: string) => fakeButtonOps[ownerText.trim()];

export const isFakeConnectPhoneMessage = (ownerText: string) =>
  fakeButtonOpOf(ownerText) !== undefined;

export const fakeConnectPhoneMessage = (
  ownerText: string,
  toolResult: string | undefined
) => {
  const op = fakeButtonOpOf(ownerText) ?? "connect";
  return toolResult === undefined
    ? {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: `call-devices-${op}-1`,
            type: "function",
            function: {
              name: devicesToolName,
              arguments: JSON.stringify({ op }),
            },
          },
        ],
      }
    : { role: "assistant", content: `Button result: ${toolResult}` };
};
