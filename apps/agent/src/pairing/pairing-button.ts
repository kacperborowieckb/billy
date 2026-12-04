import type { OwnerProofEdgePath } from "@repo/contracts/owner-proof";
import { Effect } from "effect";

import { Channel } from "../channels/channel.ts";
import { destinationOf } from "../personal-agent/delivery-send.ts";
import type { InboxEvent } from "../personal-agent/inbox.ts";
import { DevicesButtons } from "./devices-buttons.ts";
import { devicesEdgePath } from "./devices-edge-path.ts";
import { PairingButtons } from "./pairing-buttons.ts";
import { pairingEdgePath } from "./pairing-edge-path.ts";

export const pairingButtonLabel = "Connect your phone";

export const pairingButtonFailedText =
  "I could not send the Connect your phone button. Ask me to connect your phone again.";

export const devicesButtonLabel = "Your devices";

export const devicesButtonFailedText =
  "I could not send the Your devices button. Ask me for your devices again.";

interface OwnerProofButton {
  readonly requested: boolean;
  readonly label: string;
  readonly failedText: string;
  readonly edgePath: OwnerProofEdgePath;
}

const sendOwnerProofButton = Effect.fnUntraced(function* sendOwnerProofButton(
  replyTo: InboxEvent,
  { label, failedText, edgePath }: OwnerProofButton
) {
  const destination = yield* destinationOf(replyTo);
  if (destination === undefined) {
    return;
  }
  const channel = yield* Channel;
  const sent = yield* channel.sendOwnerProofLink({
    conversationId: destination.conversationId,
    text: label,
    label,
    edgePath,
  });
  if (sent._tag === "Failed") {
    yield* channel.send({
      conversationId: destination.conversationId,
      text: failedText,
    });
  }
});

export const sendPairingButtons = Effect.fnUntraced(
  function* sendPairingButtons(
    event: InboxEvent,
    replyTo: InboxEvent,
    delivery: "Confirmed" | "Failed" | "Unconfirmed"
  ) {
    const buttons: readonly OwnerProofButton[] = [
      {
        requested: yield* (yield* PairingButtons).takeRequest(event.eventId),
        label: pairingButtonLabel,
        failedText: pairingButtonFailedText,
        edgePath: pairingEdgePath,
      },
      {
        requested: yield* (yield* DevicesButtons).takeRequest(event.eventId),
        label: devicesButtonLabel,
        failedText: devicesButtonFailedText,
        edgePath: devicesEdgePath,
      },
    ];
    if (delivery !== "Confirmed") {
      return;
    }
    for (const button of buttons) {
      if (button.requested) {
        yield* sendOwnerProofButton(replyTo, button);
      }
    }
  }
);
