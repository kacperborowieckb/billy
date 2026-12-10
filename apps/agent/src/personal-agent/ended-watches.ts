import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import {
  appChannelName,
  appConversationId,
} from "../channels/app/mobile-channel.ts";
import { keepWatchingOfferOf } from "../channels/undo-offer.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { UndoMessages } from "../receipt/undo-messages.ts";
import { localTimeOf } from "../time/local-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { endedWatchText } from "../trigger/trigger-text.ts";
import { Triggers } from "../trigger/triggers.ts";
import type { StoredTrigger } from "../trigger/triggers.ts";
import { AgentStorage } from "./agent-storage.ts";
import { inPrimaryChannel } from "./channel-of-event.ts";
import { Conversation } from "./conversation.ts";
import { ownerChat } from "./owner-chat.ts";
import { quietUntil } from "./remind-due-approvals.ts";

const retryAfter = { minutes: 5 } as const;

const writeBackTextOf = (
  { trustLevel }: StoredTrigger,
  text: string,
  localTime: string
) =>
  `[Trigger, ${localTime}] ${trustLevel === "untrusted" ? markUntrustedContent(text) : text}`;

const sendEndedLine = Effect.fnUntraced(function* sendEndedLine(
  noticeId: string,
  trigger: StoredTrigger,
  localTime: string
) {
  const triggers = yield* Triggers;
  const retryLater = DateTime.now.pipe(
    Effect.flatMap((now) =>
      triggers.sendNoticeAt(noticeId, DateTime.add(now, retryAfter))
    )
  );
  const chat = yield* ownerChat;
  if (chat === undefined) {
    yield* retryLater;
    return;
  }
  const { channel, conversationId } = chat;
  const text = endedWatchText(trigger);
  const offers = [keepWatchingOfferOf(trigger.triggerId)];
  const sent = yield* channel.send({
    conversationId,
    text,
    undoOffers: offers,
  });
  if (sent._tag === "Failed" && sent.mayBeInChat !== true) {
    yield* Effect.logWarning("The end line of a watch was not sent", {
      triggerId: trigger.triggerId,
      reason: sent.reason,
    });
    yield* retryLater;
    return;
  }
  const { database } = yield* AgentStorage;
  const conversation = yield* Conversation;
  const undoMessages = yield* UndoMessages;
  yield* database.transaction(() =>
    Effect.gen(function* recordEndedLine() {
      yield* conversation.append({
        eventId: noticeId,
        rows: [
          {
            kind: "write_back",
            message: {
              role: "assistant",
              content: writeBackTextOf(trigger, text, localTime),
            },
            trustLevel: trigger.trustLevel,
            sourceConnections: [],
          },
        ],
      });
      if (sent._tag === "Confirmed" && sent.undoMessages !== undefined) {
        yield* undoMessages.record({
          eventId: noticeId,
          conversationIdOf: (name) =>
            name === appChannelName ? appConversationId : conversationId,
          messages: sent.undoMessages,
          text,
          offers,
        });
      }
      yield* triggers.dropNotice(noticeId);
    })
  );
});

const endDueWatches = Effect.fnUntraced(function* endDueWatches(
  behavior: BehaviorConfig
) {
  const triggers = yield* Triggers;
  yield* triggers.endDue;
  const due = yield* triggers.dueNotices;
  if (due.length === 0) {
    return;
  }
  const now = yield* DateTime.now;
  const timeZone = yield* ownerTimeZone(behavior);
  const quietEnd = yield* quietUntil(behavior, timeZone, now);
  if (Option.isSome(quietEnd)) {
    yield* Effect.forEach(
      due,
      ({ noticeId }) => triggers.sendNoticeAt(noticeId, quietEnd.value),
      { discard: true }
    );
    return;
  }
  const localTime = Option.match(timeZone, {
    onNone: () => `${DateTime.formatIso(now)} UTC`,
    onSome: (zone) => localTimeOf(now, zone),
  });
  for (const { noticeId, triggerId } of due) {
    const trigger = yield* triggers.byId(triggerId);
    if (!(yield* triggers.claimNotice(noticeId))) {
      continue;
    }
    if (Option.isNone(trigger) || trigger.value.state !== "ended") {
      yield* triggers.dropNotice(noticeId);
      continue;
    }
    yield* sendEndedLine(noticeId, trigger.value, localTime).pipe(
      inPrimaryChannel
    );
  }
});

export const endDueWatchesWithoutFailing = (behavior: BehaviorConfig) =>
  endDueWatches(behavior).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("The ended watches were not handled", cause)
    )
  );
