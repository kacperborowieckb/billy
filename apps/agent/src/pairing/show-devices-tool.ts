import { Effect, Schema } from "effect";

import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { DevicesButtons } from "./devices-buttons.ts";
import { devicesToolName } from "./devices-tool-names.ts";
import type { DeviceOp } from "./devices-tool-names.ts";

const ShowDevicesInput = Schema.Struct({
  op: Schema.Literal("show" satisfies DeviceOp),
});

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
      name: devicesToolName,
      description:
        "{}: offer a Your devices button, which opens the list of paired phones, where the Owner can revoke one. Code sends the button after your reply.",
      inputSchema: ShowDevicesInput,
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
