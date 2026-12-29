import { connectPhoneTool } from "../pairing/connect-phone-tool.ts";
import { devicesToolName } from "../pairing/devices-tool-names.ts";
import type { DeviceOp } from "../pairing/devices-tool-names.ts";
import { showDevicesTool } from "../pairing/show-devices-tool.ts";
import type { JoinedToolDeclaration } from "./tool-declaration.ts";

const leftOutWhen = "the Channel cannot show its button";

export const devicesTool: JoinedToolDeclaration<DeviceOp> = {
  name: devicesToolName,
  about: "The phones of the Owner that have the Billy app.",
  ability: { group: "Billy app" },
  operations: [
    {
      op: "connect",
      hint: "Connect the Billy app on the Owner's iPhone to this chat.",
      facts: {
        reads: [],
        changes: ["connections and devices"],
        needsOwner: "in the chat",
      },
      leftOutWhen,
      make: ({ services, eventId }) => connectPhoneTool(services, eventId),
    },
    {
      op: "show",
      hint: "Show the Owner the iPhones that are paired with the Billy app.",
      facts: {
        reads: ["settings"],
        changes: ["connections and devices"],
        needsOwner: "in the chat",
      },
      leftOutWhen,
      make: ({ services, eventId }) => showDevicesTool(services, eventId),
    },
  ],
};
