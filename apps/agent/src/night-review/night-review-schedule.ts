import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { Schedules } from "../schedule/schedules.ts";
import { nextOccurrence } from "../time/next-occurrence.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";

export const nightReviewTime = "03:00";

const nightReviewSourceId = "night-review";

const ensureNightReviewSchedule = Effect.fnUntraced(
  function* ensureNightReviewSchedule(behavior: BehaviorConfig) {
    const schedules = yield* Schedules;
    const timeZone = yield* ownerTimeZone(behavior);
    if (Option.isNone(timeZone)) {
      return;
    }
    const active = yield* schedules.listActive;
    if (active.some(({ action }) => action._tag === "NightReview")) {
      return;
    }
    const rule = { _tag: "Daily" as const, time: nightReviewTime };
    yield* schedules.set({
      action: { _tag: "NightReview" },
      setBy: "owner",
      dueAt: nextOccurrence(rule, yield* DateTime.now, timeZone.value),
      repeat: { rule, timeZone: timeZone.value },
      sourceEventId: nightReviewSourceId,
    });
  }
);

export const ensureNightReviewScheduleWithoutFailing = (
  behavior: BehaviorConfig
) =>
  ensureNightReviewSchedule(behavior).pipe(
    Effect.catchCause((cause) =>
      Effect.logError("The Schedule of the Night Review was not set", cause)
    )
  );
