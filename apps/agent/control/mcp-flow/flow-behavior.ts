import { DateTime } from "effect";

export const flowBehaviorAt = (now: DateTime.Utc) => {
  const clockTimeAwayFromTheRun = DateTime.formatIso(
    DateTime.add(now, { hours: 12 })
  ).slice(11, 16);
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
