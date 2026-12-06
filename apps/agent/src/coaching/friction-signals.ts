import { Option } from "effect";

import { addDays, weekdayIndexOf } from "../routine/routine-period.ts";
import { weekdayNames } from "../time/recurrence-rule.ts";
import {
  donePeriodsOf,
  firstPeriodOf,
  fullWeekStartsBefore,
} from "./coaching-series.ts";
import type { RoutineSeries } from "./coaching-series.ts";
import type { CoachingSignal } from "./coaching-signal.ts";

export const missedWeekdayWeeks = 8;

export const minMissedWeekdays = 6;

export const minOtherDoneShare = 0.5;

export const logTimeDays = 28;

export const minLogsForLogTime = 8;

export const awayShare = 0.75;

export const awayMinutes = 120;

const minutesInDay = 1440;

const slotMinutes = 30;

const minutesOf = (clock: string) => {
  const [hour = 0, minute = 0] = clock.split(":").map(Number);
  return hour * 60 + minute;
};

const clockOf = (minutes: number) => {
  const wrapped = ((minutes % minutesInDay) + minutesInDay) % minutesInDay;
  return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
};

const distanceInMinutes = (left: string, right: string) => {
  const difference = Math.abs(minutesOf(left) - minutesOf(right));
  return Math.min(difference, minutesInDay - difference);
};

const weekdayMisses = (done: ReadonlySet<string>, starts: readonly string[]) =>
  Array.from(
    { length: 7 },
    (_, offset) =>
      starts.filter((start) => !done.has(addDays(start, offset))).length
  );

export const missedWeekdaySignalsOf = (
  series: RoutineSeries,
  today: string
): readonly CoachingSignal[] => {
  const starts = fullWeekStartsBefore(today, missedWeekdayWeeks);
  const first = firstPeriodOf(series);
  const [windowStart] = starts;
  if (windowStart === undefined || first === undefined || first > windowStart) {
    return [];
  }
  const misses = weekdayMisses(donePeriodsOf(series), starts);
  const most = Math.max(...misses);
  const offset = misses.indexOf(most);
  const otherDays = 6 * missedWeekdayWeeks;
  const otherDone = misses
    .filter((_, index) => index !== offset)
    .reduce((sum, missed) => sum + (missedWeekdayWeeks - missed), 0);
  const otherShare = otherDone / otherDays;
  if (most < minMissedWeekdays || otherShare < minOtherDoneShare) {
    return [];
  }
  const weekday =
    weekdayNames[weekdayIndexOf(addDays(windowStart, offset))] ?? "";
  return [
    {
      kind: "missed_weekday",
      key: `missed_weekday:${series.routineId}:${weekday}`,
      routineId: series.routineId,
      numbers: {
        weekday,
        missed: most,
        of: missedWeekdayWeeks,
        otherDaysDonePercent: Math.round(otherShare * 100),
      },
    },
  ];
};

const medianOf = (values: readonly number[]) => {
  const sorted = values.toSorted((left, right) => left - right);
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
};

const nearAnchor = (minutes: number, anchor: number) => {
  if (minutes - anchor > minutesInDay / 2) {
    return minutes - minutesInDay;
  }
  return minutes - anchor < -minutesInDay / 2
    ? minutes + minutesInDay
    : minutes;
};

const usualLogTimeOf = (times: readonly string[], checkInTime: string) => {
  const anchor = minutesOf(checkInTime);
  const unwrapped = times.map((time) => nearAnchor(minutesOf(time), anchor));
  return clockOf(Math.round(medianOf(unwrapped) / slotMinutes) * slotMinutes);
};

export const logTimeSignalsOf = (
  series: RoutineSeries,
  today: string
): readonly CoachingSignal[] => {
  const from = addDays(today, -(logTimeDays - 1));
  const times = series.entries
    .filter(({ origin, period }) => origin === "words" && period >= from)
    .map(({ loggedAtLocalTime }) => loggedAtLocalTime);
  if (times.length < minLogsForLogTime) {
    return [];
  }
  const away = times.filter(
    (time) => distanceInMinutes(time, series.checkInTime) >= awayMinutes
  ).length;
  const suggested = usualLogTimeOf(times, series.checkInTime);
  if (away / times.length < awayShare || suggested === series.checkInTime) {
    return [];
  }
  return Option.toArray(
    Option.some<CoachingSignal>({
      kind: "log_time",
      key: `log_time:${series.routineId}:${series.checkInTime}`,
      routineId: series.routineId,
      numbers: {
        checkInTime: series.checkInTime,
        usualLogTime: suggested,
        logs: times.length,
        logsAway: away,
      },
      change: {
        choiceName: `Move to ${suggested}`,
        line: `${series.name}: check-in daily ${series.checkInTime} to ${suggested}`,
        values: {
          routineId: series.routineId,
          version: series.version,
          checkInTime: suggested,
        },
      },
    })
  );
};
