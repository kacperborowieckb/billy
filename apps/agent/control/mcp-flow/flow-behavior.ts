import { DateTime } from "effect";

import { localClockOf } from "../../src/time/local-time.ts";

export const flowBehaviorAt = (now: DateTime.Utc) => {
  const clockTimeAwayFromTheRun = localClockOf(
    DateTime.add(now, { hours: 12 }),
    DateTime.zoneMakeOffset(0)
  );
  return {
    burstQuietMillis: 0,
    outboxDelayMillis: 5000,
    firstLookGatherMillis: 0,
    quietHours: {
      start: clockTimeAwayFromTheRun,
      end: clockTimeAwayFromTheRun,
    },
  };
};
