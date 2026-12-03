import { DateTime, Option } from "effect";

import { namedTimeZone } from "../time/time-zone.ts";

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const months = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const inputTimePattern =
  /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})(?:T(?<hour>\d{2}):(?<minute>\d{2})(?::\d{2}(?:\.\d+)?)?(?<offset>Z|[+-]\d{2}:\d{2})?)?$/u;

const maxShownZoneLength = 40;

interface WallClock {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly time: string | undefined;
}

interface ShownTime {
  readonly date: string;
  readonly time: string | undefined;
  readonly label: string | undefined;
}

export interface TimeSettings {
  readonly ownerZone: Option.Option<DateTime.TimeZone>;
  readonly zoneName: unknown;
}

const dateTextOf = ({ year, month, day }: WallClock) => {
  const weekday =
    weekdays[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${weekday ?? ""} ${day} ${months[month - 1] ?? ""}`;
};

const zoneFormats = new Map<string, Intl.DateTimeFormat>();

const zoneFormatOf = (zoneId: string) => {
  const known = zoneFormats.get(zoneId);
  if (known !== undefined) {
    return known;
  }
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone: zoneId,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  zoneFormats.set(zoneId, format);
  return format;
};

const wallClockInZone = (epochMillis: number, zoneId: string): WallClock => {
  const parts = zoneFormatOf(zoneId).formatToParts(epochMillis);
  const numberOf = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  const text = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: numberOf("year"),
    month: numberOf("month"),
    day: numberOf("day"),
    time: `${text("hour")}:${text("minute")}`,
  };
};

const clockOfInput = (groups: Record<string, string | undefined>) => ({
  year: Number(groups["year"]),
  month: Number(groups["month"]),
  day: Number(groups["day"]),
  time:
    groups["hour"] === undefined
      ? undefined
      : `${groups["hour"]}:${groups["minute"]}`,
});

const isRealDate = ({ year, month, day }: WallClock) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
};

const shownZoneName = (zoneName: unknown) => {
  const text = typeof zoneName === "string" ? zoneName.trim() : "";
  return text === ""
    ? undefined
    : JSON.stringify(
        text.replaceAll(/\s+/gu, " ").slice(0, maxShownZoneLength)
      );
};

const namedZoneOf = (zoneName: unknown) =>
  typeof zoneName === "string"
    ? namedTimeZone(zoneName)
    : Option.none<DateTime.TimeZone>();

const sameZone = (
  first: DateTime.TimeZone,
  second: Option.Option<DateTime.TimeZone>
) =>
  Option.exists(
    second,
    (other) => DateTime.zoneToString(other) === DateTime.zoneToString(first)
  );

const shownInZone = (
  clock: WallClock,
  zone: DateTime.TimeZone,
  ownerZone: Option.Option<DateTime.TimeZone>
): ShownTime => ({
  date: dateTextOf(clock),
  time: clock.time,
  label: sameZone(zone, ownerZone) ? undefined : DateTime.zoneToString(zone),
});

const shownOfInput = (
  groups: Record<string, string | undefined>,
  { ownerZone, zoneName }: TimeSettings
): ShownTime | undefined => {
  const clock = clockOfInput(groups);
  if (!isRealDate(clock)) {
    return undefined;
  }
  const named = namedZoneOf(zoneName);
  const asked = shownZoneName(zoneName);
  if (clock.time === undefined) {
    return { date: dateTextOf(clock), time: undefined, label: undefined };
  }
  const { offset } = groups;
  if (offset === undefined) {
    if (Option.isSome(named)) {
      return shownInZone(clock, named.value, ownerZone);
    }
    return {
      date: dateTextOf(clock),
      time: clock.time,
      label: asked,
    };
  }
  const epochMillis = Date.parse(
    `${groups["year"]}-${groups["month"]}-${groups["day"]}T${clock.time}:00${offset}`
  );
  if (Number.isNaN(epochMillis)) {
    return undefined;
  }
  const shownZone = Option.isSome(named) ? named : ownerZone;
  if (Option.isNone(shownZone)) {
    return {
      date: dateTextOf(clock),
      time: clock.time,
      label: offset === "Z" ? "+00:00" : offset,
    };
  }
  return shownInZone(
    wallClockInZone(epochMillis, DateTime.zoneToString(shownZone.value)),
    shownZone.value,
    ownerZone
  );
};

export const shownTimeOf = (
  value: unknown,
  settings: TimeSettings
): ShownTime | undefined => {
  if (typeof value !== "string") {
    return undefined;
  }
  const groups = inputTimePattern.exec(value.trim())?.groups;
  return groups === undefined ? undefined : shownOfInput(groups, settings);
};

const withLabel = (text: string, label: string | undefined) =>
  label === undefined ? text : `${text} ${label}`;

const fullTextOf = ({ date, time, label }: ShownTime) =>
  withLabel(time === undefined ? date : `${date} ${time}`, label);

export const shownTimeText = (
  value: unknown,
  settings: TimeSettings,
  asInput: (value: unknown) => string
) => {
  const shown = shownTimeOf(value, settings);
  return shown === undefined ? asInput(value) : fullTextOf(shown);
};

export const shownTimeRangeText = (
  { from, to }: { readonly from: unknown; readonly to: unknown },
  settings: TimeSettings,
  asInput: (value: unknown) => string
) => {
  const first = shownTimeOf(from, settings);
  const second = shownTimeOf(to, settings);
  if (
    first?.time !== undefined &&
    second?.time !== undefined &&
    first.date === second.date &&
    first.label === second.label
  ) {
    return withLabel(`${first.date} ${first.time}-${second.time}`, first.label);
  }
  const textOf = (shown: ShownTime | undefined, value: unknown) =>
    shown === undefined ? asInput(value) : fullTextOf(shown);
  return `${textOf(first, from)} - ${textOf(second, to)}`;
};
