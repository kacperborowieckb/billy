import type { DateTime } from "effect";
import { Effect, Option } from "effect";

import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { QuietHours } from "../time/quiet-hours.ts";
import { ensureBrief } from "./brief.ts";
import type { BriefServices } from "./brief.ts";

export interface OwnerDayServices extends BriefServices {
  readonly preferences: OwnerPreferences["Service"];
  readonly defaultQuietHours: QuietHours;
}

export interface OwnerDayMove {
  readonly timeZone: DateTime.TimeZone.Named;
  readonly eventId: string;
  readonly replacesGuess: boolean;
}

export const isGuess = (stored: Option.Option<{ readonly source: string }>) =>
  Option.isSome(stored) && stored.value.source === "guess";

export const moveOwnerDayToTimeZone = Effect.fnUntraced(
  function* moveOwnerDayToTimeZone(
    services: OwnerDayServices,
    { timeZone, eventId, replacesGuess }: OwnerDayMove
  ) {
    const { preferences, schedules, defaultQuietHours } = services;
    const movedOneTime = replacesGuess
      ? yield* schedules.moveOneTimeToTimeZone(timeZone, eventId)
      : [];
    const movedRepeating = yield* schedules.moveRepeatingToTimeZone(
      timeZone,
      eventId
    );
    const { quietHours } = yield* preferences.quietHours(defaultQuietHours);
    yield* ensureBrief(services, {
      timeZone,
      localTime: quietHours.end,
      eventId,
    });
    return [...movedRepeating, ...movedOneTime];
  }
);
