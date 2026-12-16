import { DateTime } from "effect";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";

export const alarmSecondsOfReminderDueAt = (dueAt: DateTime.Utc) => {
  const checkAt = DateTime.subtract(dueAt, {
    milliseconds: defaultBehaviorConfig.reminderCheckLeadMillis,
  });
  const alarmAt = DateTime.isGreaterThan(checkAt, DateTime.nowUnsafe())
    ? checkAt
    : dueAt;
  return DateTime.toEpochMillis(alarmAt) / 1000;
};
