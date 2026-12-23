import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import {
  appChannelName,
  appConversationId,
} from "../channels/app/mobile-channel.ts";
import { Channel } from "../channels/channel.ts";
import {
  acknowledgeOfferOf,
  fixWatchOfferOf,
  keepWatchingOfferOf,
  watchStopOfferOf,
} from "../channels/undo-offer.ts";
import type { UndoOffer } from "../channels/undo-offer.ts";
import { McpConnections } from "../mcp/mcp-connections.ts";
import { McpHubPort } from "../mcp/mcp-hub-contract.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { isRunHeld } from "../own-work/own-work-state.ts";
import { UndoMessages } from "../receipt/undo-messages.ts";
import { factsOfTurn } from "../run-tools/facts-of-run.ts";
import { localTimeOf } from "../time/local-time.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { watchedSourceNameOf } from "../trigger/trigger-card.ts";
import { serviceReadOf } from "../trigger/trigger-read.ts";
import {
  endedWatchText,
  pausedWatchText,
  uncheckedWatchText,
} from "../trigger/trigger-text.ts";
import type {
  TriggerNoticeKind,
  TriggerPauseReason,
} from "../trigger/trigger-values.ts";
import { Triggers } from "../trigger/triggers.ts";
import type { StoredTrigger } from "../trigger/triggers.ts";
import { AgentStorage } from "./agent-storage.ts";
import { inPrimaryChannel } from "./channel-of-event.ts";
import { connectButtonFailedText, connectEdgePath } from "./connect-buttons.ts";
import { Conversation } from "./conversation.ts";
import { ownerChat } from "./owner-chat.ts";
import { quietUntil } from "./remind-due-approvals.ts";

const retryAfter = { minutes: 5 } as const;

const isStillTrue = (kind: TriggerNoticeKind, trigger: StoredTrigger) => {
  switch (kind) {
    case "ended": {
      return trigger.state === "ended";
    }
    case "unchecked": {
      return trigger.state === "active" && trigger.toldUnchecked;
    }
    default: {
      return trigger.pausedFor === kind;
    }
  }
};

const pausedOffersOf = (
  reason: TriggerPauseReason,
  triggerId: string
): readonly UndoOffer[] => {
  switch (reason) {
    case "tracker_deleted": {
      return [acknowledgeOfferOf(triggerId)];
    }
    case "broken_check": {
      return [fixWatchOfferOf(triggerId), watchStopOfferOf(triggerId)];
    }
    default: {
      return [watchStopOfferOf(triggerId)];
    }
  }
};

const serviceNameOf = Effect.fnUntraced(function* serviceNameOf({
  read,
}: StoredTrigger) {
  const { catalog } = yield* McpConnections;
  return read === undefined ? "" : watchedSourceNameOf(catalog, read);
});

const noticeLineOf = Effect.fnUntraced(function* noticeLineOf(
  kind: TriggerNoticeKind,
  trigger: StoredTrigger
) {
  const { triggerId } = trigger;
  switch (kind) {
    case "ended": {
      return {
        text: endedWatchText(trigger),
        offers: [keepWatchingOfferOf(triggerId)],
      };
    }
    case "unchecked": {
      return {
        text: uncheckedWatchText(trigger),
        offers: [watchStopOfferOf(triggerId)],
      };
    }
    default: {
      return {
        text: pausedWatchText(trigger, kind, yield* serviceNameOf(trigger)),
        offers: pausedOffersOf(kind, triggerId),
      };
    }
  }
});

const sendReconnectButton = Effect.fnUntraced(function* sendReconnectButton(
  conversationId: string,
  trigger: StoredTrigger
) {
  const read = serviceReadOf(trigger.read);
  if (read === undefined) {
    return;
  }
  const channel = yield* Channel;
  const { routingId } = yield* McpHubPort;
  const label = `Reconnect ${yield* serviceNameOf(trigger)}`;
  const sent = yield* channel.sendOwnerProofLink({
    conversationId,
    text: label,
    label,
    edgePath: connectEdgePath(read.connection, routingId),
  });
  if (sent._tag === "Failed") {
    yield* channel.send({ conversationId, text: connectButtonFailedText });
  }
});

const writeBackTextOf = (
  { trustLevel }: StoredTrigger,
  text: string,
  localTime: string
) =>
  `[Trigger, ${localTime}] ${trustLevel === "untrusted" ? markUntrustedContent(text) : text}`;

interface DueNotice {
  readonly noticeId: string;
  readonly kind: TriggerNoticeKind;
  readonly trigger: StoredTrigger;
  readonly localTime: string;
}

const sendNotice = Effect.fnUntraced(function* sendNotice({
  noticeId,
  kind,
  trigger,
  localTime,
}: DueNotice) {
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
  const { text, offers } = yield* noticeLineOf(kind, trigger);
  const sent = yield* channel.send({
    conversationId,
    text,
    undoOffers: offers,
  });
  if (sent._tag === "Failed" && sent.mayBeInChat !== true) {
    yield* Effect.logWarning("A line of a watch was not sent", {
      triggerId: trigger.triggerId,
      kind,
      reason: sent.reason,
    });
    yield* retryLater;
    return;
  }
  const { database } = yield* AgentStorage;
  const conversation = yield* Conversation;
  const undoMessages = yield* UndoMessages;
  yield* database.transaction(() =>
    Effect.gen(function* recordNoticeLine() {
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
  if (kind === "lost_access") {
    yield* sendReconnectButton(conversationId, trigger);
  }
});

const sendDueWatchNotices = Effect.fnUntraced(function* sendDueWatchNotices(
  behavior: BehaviorConfig
) {
  if (yield* isRunHeld(factsOfTurn.trigger.startedBy)) {
    return;
  }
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
  for (const { noticeId, triggerId, kind } of due) {
    const trigger = yield* triggers.byId(triggerId);
    if (!(yield* triggers.claimNotice(noticeId))) {
      continue;
    }
    if (Option.isNone(trigger) || !isStillTrue(kind, trigger.value)) {
      yield* triggers.dropNotice(noticeId);
      continue;
    }
    yield* sendNotice({
      noticeId,
      kind,
      trigger: trigger.value,
      localTime,
    }).pipe(inPrimaryChannel);
  }
});

export const sendDueWatchNoticesWithoutFailing = (behavior: BehaviorConfig) =>
  sendDueWatchNotices(behavior).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("The lines of the watches were not handled", cause)
    )
  );
