import { Effect } from "effect";

import { Channel } from "../channels/channel.ts";
import { destinationOf } from "../personal-agent/delivery-send.ts";
import type { InboxEvent } from "../personal-agent/inbox.ts";
import { PairingButtons } from "./pairing-buttons.ts";
import { pairingEdgePath } from "./pairing-edge-path.ts";

export const pairingButtonLabel = "Connect your phone";

export const pairingButtonFailedText =
  "I could not send the Connect your phone button. Ask me to connect your phone again.";

export const sendPairingButton = Effect.fnUntraced(function* sendPairingButton(
  event: InboxEvent,
  replyTo: InboxEvent,
  delivery: "Confirmed" | "Failed" | "Unconfirmed"
) {
  const requested = yield* (yield* PairingButtons).takeRequest(event.eventId);
  if (!requested || delivery !== "Confirmed") {
    return;
  }
  const destination = yield* destinationOf(replyTo);
  if (destination === undefined) {
    return;
  }
  const channel = yield* Channel;
  const sent = yield* channel.sendOwnerProofLink({
    conversationId: destination.conversationId,
    text: pairingButtonLabel,
    label: pairingButtonLabel,
    edgePath: pairingEdgePath,
  });
  if (sent._tag === "Failed") {
    yield* channel.send({
      conversationId: destination.conversationId,
      text: pairingButtonFailedText,
    });
  }
});
