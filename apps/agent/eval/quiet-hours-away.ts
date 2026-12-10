import { DateTime, Effect } from "effect";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { localClockTimeOf, ownerZone } from "./owner-clock.ts";

export const moveQuietHoursAwayFromNow = Effect.fnUntraced(
  function* moveQuietHoursAwayFromNow(eventId: string) {
    const preferences = yield* OwnerPreferences;
    const now = yield* DateTime.now;
    const timeZone = yield* ownerZone;
    const hoursFromNow = (hours: number) =>
      localClockTimeOf(DateTime.add(now, { hours }), timeZone);
    yield* preferences.setQuietHours(
      { start: hoursFromNow(12), end: hoursFromNow(13) },
      defaultBehaviorConfig.quietHours,
      eventId
    );
  }
);
