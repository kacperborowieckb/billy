import { Effect } from "effect";

import { Journal } from "../src/journal/journal.ts";
import { briefScheduleIdOf, ensureBrief } from "../src/schedule/brief.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { ownerZone } from "./owner-clock.ts";

const seededBriefTime = "08:00";

export const ensureSeededBrief = Effect.fnUntraced(function* ensureSeededBrief(
  eventId: string
) {
  const schedules = yield* Schedules;
  const journal = yield* Journal;
  const timeZone = yield* ownerZone;
  yield* ensureBrief(
    { schedules, journal },
    { timeZone, localTime: seededBriefTime, eventId }
  );
  return yield* briefScheduleIdOf({ journal });
});
