import { Effect } from "effect";

import { NoToolInput } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { DevicesButtons } from "./devices-buttons.ts";
import { showDevicesToolName } from "./show-devices-tool-name.ts";

export interface ShowDevicesToolServices extends Omit<
  RecordedToolServices,
  "eventId"
> {
  readonly devicesButtons: DevicesButtons["Service"];
}

export const showDevicesTool = (
  { devicesButtons, progress, redactor }: ShowDevicesToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: showDevicesToolName,
      ability: {
        group: "Billy app",
        hint: "Show the Owner the iPhones that are paired with the Billy app.",
      },
      description:
        "Offer the Owner a Your devices button. The page that it opens lists the iPhones that are paired with the Billy app, each with a Revoke button, for example for a lost phone. It changes nothing: only the Owner revokes, on the page. Code sends the button after your reply. Without a successful call of this tool in this Turn, no button comes, so call it each time the Owner asks to see, remove, or revoke a paired phone or device, also after an earlier button. You cannot revoke a device yourself. Never write a link.",
      inputSchema: NoToolInput,
      callClass: "Read",
      failureMessage: "The Your devices button could not be prepared.",
      work: () =>
        devicesButtons.request(eventId).pipe(
          Effect.as({
            notice:
              "Code sends a Your devices button after your reply. Tell the Owner to tap it and to press Revoke next to the phone to remove. Do not write a link.",
          })
        ),
    }
  );
