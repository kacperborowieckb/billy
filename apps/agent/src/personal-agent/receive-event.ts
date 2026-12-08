import { Effect, Option } from "effect";

import { DeviceSockets } from "../display-transcript/device-sockets.ts";
import { DisplayTranscript } from "../display-transcript/display-transcript.ts";
import { transcriptChanged } from "../display-transcript/transcript-sinks.ts";
import type { Event } from "../event.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { AgentStorage } from "./agent-storage.ts";
import { Inbox } from "./inbox.ts";
import { cancelQueuedSendOfPress } from "./outbox-sender.ts";
import { OwnerChannelConversation } from "./owner-channel-conversation.ts";

const textlessMessageLabel = "(recording)";

export const receiveEvent = Effect.fnUntraced(function* receiveEvent(
  event: Event,
  givenEventId?: string
) {
  const { database } = yield* AgentStorage;
  const inbox = yield* Inbox;
  const ownerConversation = yield* OwnerChannelConversation;
  const proactiveMessages = yield* ProactiveMessages;
  const transcript = yield* DisplayTranscript;
  const sockets = yield* DeviceSockets;

  const storedOwnerMessage = yield* database.transaction(() =>
    Effect.gen(function* storeAndConnect() {
      const eventId = yield* inbox.storeEvent(event, givenEventId);
      if (event._tag !== "OwnerMessage" || Option.isNone(eventId)) {
        return false;
      }
      yield* ownerConversation.remember(event);
      yield* proactiveMessages.connect(eventId.value);
      yield* transcript.appendOwnerText(
        { ...event, text: event.text || textlessMessageLabel },
        eventId.value
      );
      return true;
    })
  );
  if (event._tag === "UndoPressed") {
    yield* cancelQueuedSendOfPress(event);
  }
  if (storedOwnerMessage) {
    yield* transcriptChanged(sockets);
  }
  return storedOwnerMessage;
});
