import { Effect } from "effect";

import { NoToolInput } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { connectPhoneToolName } from "./connect-phone-tool-name.ts";
import type { PairingButtons } from "./pairing-buttons.ts";
import { showDevicesToolName } from "./show-devices-tool-name.ts";

export interface ConnectPhoneToolServices extends Omit<
  RecordedToolServices,
  "eventId"
> {
  readonly pairingButtons: PairingButtons["Service"];
}

export const connectPhoneTool = (
  { pairingButtons, progress, redactor }: ConnectPhoneToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: connectPhoneToolName,
      ability: {
        group: "Billy app",
        hint: "Connect the Billy app on the Owner's iPhone to this chat.",
      },
      description:
        "Offer the Owner a Connect your phone button, which pairs the Billy app on an iPhone with this chat. It changes nothing. Code sends the button after your reply. The page that it opens shows a QR code and a link for the app. Without a successful call of this tool in this Turn, no button comes, so call it each time the Owner asks to connect a phone, also after an earlier button. Never write a link or a code yourself. After the call, tell the Owner to tap the button.",
      inputSchema: NoToolInput,
      callClass: "Read",
      failureMessage: "The Connect your phone button could not be prepared.",
      work: () =>
        pairingButtons.request(eventId).pipe(
          Effect.as({
            notice:
              "Code sends a Connect your phone button after your reply. Tell the Owner to tap it, then scan the QR code in the Billy app, or open the link on the iPhone that has the app. Do not write a link or a code.",
          })
        ),
    }
  );

export const withoutConnectPhoneUnlessShown = (
  tools: AgentTools,
  showsOwnerProofLinks: boolean
): AgentTools => {
  if (showsOwnerProofLinks) {
    return tools;
  }
  const {
    [connectPhoneToolName]: _connectPhone,
    [showDevicesToolName]: _showDevices,
    ...shownTools
  } = tools;
  return shownTools;
};

export const connectPhoneInstructionsFor = (
  showsOwnerProofLinks: boolean
): readonly string[] =>
  showsOwnerProofLinks
    ? []
    : [
        `This chat cannot show the Connect your phone button yet, so ${connectPhoneToolName} is not in your tools here and no such button comes. When the Owner asks to connect a phone, say that this chat cannot show that button yet, and that you can send it in Telegram when the Owner uses Telegram, or that the Operator can make a pairing code.`,
        `This chat cannot show the Your devices button yet, so ${showDevicesToolName} is not in your tools here. When the Owner asks to see or revoke a paired device, say that the Billy app lists the devices in its settings, and that you can send the Your devices button in Telegram when the Owner uses Telegram.`,
      ];
