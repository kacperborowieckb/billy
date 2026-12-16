import { DateTime, Duration } from "effect";

export const removalPeriodDays = 30;

export const deletionDateAfterRemoval = (removedAt: DateTime.Utc) =>
  DateTime.addDuration(removedAt, Duration.days(removalPeriodDays));
