import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Channel } from "../channels/channel.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import { endDayText, fixWatchText } from "../trigger/trigger-text.ts";
import { Triggers } from "../trigger/triggers.ts";
import { Conversation } from "./conversation.ts";
import type { ConversationRow } from "./conversation.ts";

export const stoppedWatchPressNotice = "Stopped";

export const alreadyStoppedWatchPressNotice = "This watch is already stopped";

export const keptWatchingPressNotice = "I keep watching";

export const alreadyWatchingPressNotice = "This watch already goes on";

const ownerTapRow = (content: string): ConversationRow => ({
  kind: "receipt",
  message: { role: "assistant", content },
  trustLevel: "owner",
  sourceConnections: [],
});

export const acknowledgedWatchPressNotice = "OK";

export const fixWatchPressNotice = "Tell me what to do";

export const noLongerBrokenPressNotice = "This no longer needs a fix";

export const pressAcknowledgeWatch = Effect.fnUntraced(
  function* pressAcknowledgeWatch(triggerId: string) {
    yield* (yield* Triggers).acknowledgePause(triggerId);
    return acknowledgedWatchPressNotice;
  }
);

export const pressFixWatch = Effect.fnUntraced(function* pressFixWatch(
  eventId: string,
  conversationId: string,
  triggerId: string
) {
  const trigger = yield* (yield* Triggers).byId(triggerId);
  if (Option.isNone(trigger) || trigger.value.pausedFor !== "broken_check") {
    return noLongerBrokenPressNotice;
  }
  const text = fixWatchText(trigger.value);
  yield* (yield* Channel).send({ conversationId, text });
  yield* (yield* Conversation).append({
    eventId,
    recordedAs: `${eventId}:fix-watch`,
    rows: [
      {
        kind: "receipt",
        message: {
          role: "assistant",
          content: `(The Owner tapped Fix it for the watch ${triggerId}, which code paused because its check stopped working. Code asked the Owner to reply "fix it". On that reply, call the triggers tool: list, then change with a new script, and give read again for a service.)`,
        },
        trustLevel: "owner",
        sourceConnections: [],
      },
    ],
  });
  return fixWatchPressNotice;
});

export const pressStopWatch = Effect.fnUntraced(function* pressStopWatch(
  eventId: string,
  triggerId: string
) {
  if (!(yield* (yield* Triggers).stop(triggerId))) {
    return alreadyStoppedWatchPressNotice;
  }
  yield* (yield* Conversation).append({
    eventId,
    recordedAs: `${eventId}:stop-watch`,
    rows: [
      ownerTapRow(
        `(The Owner tapped Stop. Code stopped the watch ${triggerId}: it checks nothing more.)`
      ),
    ],
  });
  return stoppedWatchPressNotice;
});

export const pressKeepWatching = Effect.fnUntraced(function* pressKeepWatching(
  behavior: BehaviorConfig,
  eventId: string,
  triggerId: string
) {
  const triggers = yield* Triggers;
  const kept = yield* triggers.keepWatching(triggerId);
  const trigger = yield* triggers.byId(triggerId);
  if (Option.isNone(trigger) || trigger.value.state === "stopped") {
    return alreadyStoppedWatchPressNotice;
  }
  if (!kept) {
    return alreadyWatchingPressNotice;
  }
  const preferences = yield* OwnerPreferences;
  const timeZone = yield* ownerTimeZone(behavior).pipe(
    Effect.provideService(OwnerPreferences, preferences)
  );
  yield* (yield* Conversation).append({
    eventId,
    recordedAs: `${eventId}:keep-watching`,
    rows: [
      ownerTapRow(
        `(The Owner tapped Keep watching. The watch ${triggerId} goes on until ${endDayText(trigger.value, timeZone)}.)`
      ),
    ],
  });
  return keptWatchingPressNotice;
});
