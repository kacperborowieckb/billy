import { Effect } from "effect";

import { sendScreenOfTurn } from "../background-job/current-screen.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { sendPageCards } from "../billy-page/send-page-cards.ts";
import { sendPageCopies } from "../billy-page/send-page-copies.ts";
import { inTranscriptTurn } from "../display-transcript/display-transcript.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { sendPairingButtons } from "../pairing/pairing-button.ts";
import { sendConnectButtons } from "./connect-buttons.ts";
import type { InboxEvent } from "./inbox.ts";
import { advanceOnboardingAfterReply } from "./onboarding-turns.ts";
import { isVoiceCardDue, sendVoiceCard } from "./voice-card-send.ts";

interface DeliveredReply {
  readonly event: InboxEvent;
  readonly replyTo: InboxEvent;
  readonly delivery: "Confirmed" | "Failed" | "Unconfirmed";
}

export const sendMessagesAfterReply = Effect.fnUntraced(
  function* sendMessagesAfterReply(
    behavior: BehaviorConfig,
    { event, replyTo, delivery }: DeliveredReply
  ) {
    const answersOwner =
      event._tag === "OwnerMessage" && delivery === "Confirmed";
    const connections = yield* McpConnections;
    const voiceCardFollows =
      answersOwner &&
      (yield* connections.connectRequestsOf(event.eventId)).length === 0 &&
      (yield* isVoiceCardDue);
    if (answersOwner) {
      yield* advanceOnboardingAfterReply(event);
    }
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
    if (voiceCardFollows) {
      yield* sendVoiceCard(behavior).pipe(inTranscriptTurn(event.eventId));
    }
  }
);
