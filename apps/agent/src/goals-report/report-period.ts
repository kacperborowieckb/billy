import { DateTime, Duration } from "effect";

import type { UsagePeriod } from "../model-gateway/self-started-usage.ts";

export const weeksBeforeRelease = 2;

export const weeksAfterRelease = 4;

const daysPerWeek = 7;

export type ReportPeriod = UsagePeriod;

export const periodUntil = (
  { from, before }: ReportPeriod,
  end: DateTime.Utc
): ReportPeriod => ({ from, before: DateTime.min(before, end) });

export const daysIn = ({ from, before }: ReportPeriod) =>
  Math.max(
    0,
    Math.round(Duration.toDays(DateTime.distance(from, before)) * 10) / 10
  );

interface ReportWeek extends ReportPeriod {
  readonly week: number;
}

const weeksFrom = (release: DateTime.Utc, weeks: number) =>
  DateTime.addDuration(release, { days: weeks * daysPerWeek });

export const baselinePeriodOf = (release: DateTime.Utc): ReportPeriod => ({
  from: weeksFrom(release, -weeksBeforeRelease),
  before: release,
});

export const measuredPeriodOf = (release: DateTime.Utc): ReportPeriod => ({
  from: release,
  before: weeksFrom(release, weeksAfterRelease),
});

const weekOf = (release: DateTime.Utc, start: number): ReportWeek => ({
  week: start < 0 ? start : start + 1,
  from: weeksFrom(release, start),
  before: weeksFrom(release, start + 1),
});

export const reportWeeksOf = (release: DateTime.Utc): readonly ReportWeek[] =>
  Array.from({ length: weeksBeforeRelease + weeksAfterRelease }, (_, index) =>
    weekOf(release, index - weeksBeforeRelease)
  );
