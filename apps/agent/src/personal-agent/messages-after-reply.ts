import { Effect } from "effect";

import { sendScreenOfTurn } from "../background-job/current-screen.ts";
import { sendPageCards } from "../billy-page/send-page-cards.ts";
import { sendPageCopies } from "../billy-page/send-page-copies.ts";
import { inTranscriptTurn } from "../display-transcript/display-transcript.ts";
import { sendPairingButtons } from "../pairing/pairing-button.ts";
import { sendConnectButtons } from "./connect-buttons.ts";
import type { InboxEvent } from "./inbox.ts";

export const sendMessagesAfterReply = Effect.fnUntraced(
  function* sendMessagesAfterReply(
    event: InboxEvent,
    replyTo: InboxEvent,
    delivery: "Confirmed" | "Failed" | "Unconfirmed"
  ) {
    yield* sendConnectButtons(event, replyTo, delivery);
    yield* sendPairingButtons(event, replyTo, delivery);
    yield* sendScreenOfTurn(event, replyTo, delivery).pipe(
      inTranscriptTurn(event.eventId)
    );
    yield* sendPageCards(event, replyTo, delivery).pipe(
      inTranscriptTurn(event.eventId)
    );
    yield* sendPageCopies(event, replyTo, delivery).pipe(
      inTranscriptTurn(event.eventId)
    );
  }
);
