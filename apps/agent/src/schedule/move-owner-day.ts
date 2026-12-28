import type { DateTime } from "effect";
import { Effect } from "effect";

import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { QuietHours } from "../time/quiet-hours.ts";
import { ensureBrief } from "./brief.ts";
import type { BriefServices } from "./brief.ts";

export interface OwnerDayServices extends BriefServices {
  readonly preferences: OwnerPreferences["Service"];
  readonly defaultQuietHours: QuietHours;
}

export const moveOwnerDayToTimeZone = Effect.fnUntraced(
  function* moveOwnerDayToTimeZone(
    services: OwnerDayServices,
    timeZone: DateTime.TimeZone.Named,
    eventId: string
  ) {
    const { preferences, schedules, defaultQuietHours } = services;
    const moved = yield* schedules.moveRepeatingToTimeZone(timeZone, eventId);
    const { quietHours } = yield* preferences.quietHours(defaultQuietHours);
    yield* ensureBrief(services, {
      timeZone,
      localTime: quietHours.end,
      eventId,
    });
    return moved;
  }
);
