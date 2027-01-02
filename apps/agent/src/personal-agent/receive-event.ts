import { Effect, Option } from "effect";

import { DeviceSockets } from "../display-transcript/device-sockets.ts";
import { DisplayTranscript } from "../display-transcript/display-transcript.ts";
import { transcriptChanged } from "../display-transcript/transcript-sinks.ts";
import type { Event } from "../event.ts";
import {
  endFeedbackQuestion,
  keepFeedback,
} from "../feedback/feedback-store.ts";
import type { SentFeedback } from "../feedback/sent-feedback.ts";
import {
  ownWorkModeAskedBy,
  ownWorkModeOfCommand,
} from "../own-work/own-work-request.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { ProactiveMessages } from "../proactive/proactive-messages.ts";
import { AgentStorage } from "./agent-storage.ts";
import { Inbox } from "./inbox.ts";
import { cancelQueuedSendOfPress } from "./outbox-sender.ts";
import { OwnerChannelConversation } from "./owner-channel-conversation.ts";

interface ReceivedMessage {
  readonly file?: FileEventIdentity | undefined;
  readonly isHandledByCode?: boolean;
  readonly feedback?: SentFeedback | undefined;
}

interface FileEventIdentity {
  readonly eventId: string;
  readonly fileId: string;
}

const refusedFileLabel = "(file)";

export const receiveEvent = Effect.fnUntraced(function* receiveEvent(
  event: Event,
  { file, isHandledByCode = false, feedback }: ReceivedMessage = {}
) {
  const { database } = yield* AgentStorage;
  const inbox = yield* Inbox;
  const ownerConversation = yield* OwnerChannelConversation;
  const proactiveMessages = yield* ProactiveMessages;
  const transcript = yield* DisplayTranscript;
  const sockets = yield* DeviceSockets;
  const preferences = yield* OwnerPreferences;
  const ownWorkMode =
    file === undefined ? ownWorkModeAskedBy(event) : Option.none();

  const storedOwnerMessage = yield* database.transaction(() =>
    Effect.gen(function* storeAndConnect() {
      const eventId = yield* inbox.storeEvent(event, file?.eventId);
      if (Option.isSome(eventId) && Option.isSome(ownWorkMode)) {
        yield* preferences.setOwnWork(ownWorkMode.value, eventId.value);
      }
      if (event._tag !== "OwnerMessage" || Option.isNone(eventId)) {
        return false;
      }
      yield* ownerConversation.remember(event);
      if (feedback?._tag !== "Answer") {
        yield* endFeedbackQuestion(event.channel);
      }
      yield* feedback === undefined
        ? proactiveMessages.connect(eventId.value)
        : keepFeedback(eventId.value, event, feedback);
      yield* transcript.appendOwnerText(
        file === undefined && event.text === ""
          ? { ...event, text: refusedFileLabel }
          : event,
        eventId.value,
        file?.fileId
      );
      if (
        isHandledByCode ||
        (Option.isSome(ownWorkModeOfCommand(event)) && file === undefined)
      ) {
        yield* inbox.markDone(
          yield* inbox.ownerMessagesWithIds([eventId.value])
        );
      }
      return true;
    })
  );
  if (event._tag === "UndoPressed") {
    yield* cancelQueuedSendOfPress(event);
  }
  if (storedOwnerMessage) {
    yield* transcriptChanged({ transcript, sockets });
  }
  return storedOwnerMessage;
});
