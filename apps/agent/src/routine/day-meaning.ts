import type { StoredTracker } from "./routines.ts";

export const defaultDayMeaning = "the local day of the entry";

export const dayMeaningOf = ({
  dayMeaning,
}: Pick<StoredTracker, "dayMeaning">) => dayMeaning ?? defaultDayMeaning;
