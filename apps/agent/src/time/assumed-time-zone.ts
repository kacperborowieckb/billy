import { Cause, DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Channel } from "../channels/channel.ts";
import { Journal } from "../journal/journal.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { OwnerChannelConversation } from "../personal-agent/owner-channel-conversation.ts";
import { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { AssumedTimeZoneSource } from "../preferences/time-zone-preference.ts";
import { isGuess, moveOwnerDayToTimeZone } from "../schedule/move-owner-day.ts";
import { Schedules, thenRearm } from "../schedule/schedules.ts";
import { localClockOf } from "./local-time.ts";
import { namedTimeZone } from "./time-zone.ts";

export type AssumingBehavior = Pick<BehaviorConfig, "quietHours">;

export const assumeTimeZone = Effect.fnUntraced(function* assumeTimeZone(
  { quietHours }: AssumingBehavior,
  name: string,
  source: AssumedTimeZoneSource
) {
  const zone = namedTimeZone(name);
  if (Option.isNone(zone)) {
    return Option.none<DateTime.TimeZone.Named>();
  }
  const { database } = yield* AgentStorage;
  const preferences = yield* OwnerPreferences;
  const services = {
    preferences,
    schedules: yield* Schedules,
    journal: yield* Journal,
    defaultQuietHours: quietHours,
  };
  const eventId = `time-zone-${source}:${crypto.randomUUID()}`;
  return yield* database.transaction(() =>
    Effect.gen(function* assumeInTransaction() {
      const earlier = yield* preferences.readRaw("time_zone");
      const { changed } = yield* preferences.assumeTimeZone(zone.value, {
        source,
        eventId,
      });
      if (!changed) {
        return Option.none<DateTime.TimeZone.Named>();
      }
      yield* moveOwnerDayToTimeZone(services, {
        timeZone: zone.value,
        eventId,
        replacesGuess: isGuess(earlier),
      });
      return zone;
    })
  );
}, thenRearm);

export const timeZoneMovedText = (
  zone: DateTime.TimeZone.Named,
  now: DateTime.Utc
) =>
  `looks like you're on ${DateTime.zoneToString(zone)} time, so it's ${localClockOf(now, zone)} for you and i'll go by that. if that's wrong, tell me your city`;

export const announceTimeZone = Effect.fnUntraced(
  function* announceTimeZone(zone: DateTime.TimeZone.Named) {
    const channel = yield* Channel;
    const conversation = yield* (yield* OwnerChannelConversation).of(
      channel.name
    );
    if (conversation === undefined) {
      return;
    }
    yield* channel.send({
      conversationId: conversation.conversationId,
      text: timeZoneMovedText(zone, yield* DateTime.now),
    });
  },
  Effect.catchCause((cause) =>
    Effect.logError("The new time zone was not announced", Cause.squash(cause))
  )
);
