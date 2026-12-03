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
  /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})(?:T(?<hour>\d{2}):(?<minute>\d{2})(?::(?<second>\d{2})(?:\.(?<fraction>\d+))?)?(?<offset>Z|[+-]\d{2}:\d{2})?)?$/u;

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
  const { weekDay } = DateTime.toPartsUtc(
    DateTime.makeUnsafe({ year, month, day })
  );
  return `${weekdays[weekDay] ?? ""} ${day} ${months[month - 1] ?? ""}`;
};

const twoDigits = (value: number) => String(value).padStart(2, "0");

const timeTextOf = (
  hour: number | string | undefined,
  minute: number | string,
  second: number | string
) => {
  const base = `${twoDigits(Number(hour ?? 0))}:${twoDigits(Number(minute))}`;
  return Number(second) === 0 ? base : `${base}:${twoDigits(Number(second))}`;
};

const wallClockInZone = (
  instant: DateTime.Utc,
  zone: DateTime.TimeZone
): WallClock => {
  const { year, month, day, hour, minute, second } = DateTime.toParts(
    DateTime.setZone(instant, zone)
  );
  return { year, month, day, time: timeTextOf(hour, minute, second) };
};

const clockOfInput = (groups: Record<string, string | undefined>) => ({
  year: Number(groups["year"]),
  month: Number(groups["month"]),
  day: Number(groups["day"]),
  time:
    groups["hour"] === undefined
      ? undefined
      : timeTextOf(
          groups["hour"],
          groups["minute"] ?? "0",
          groups["second"] ?? "0"
        ),
});

const isRealDate = ({ year, month, day }: WallClock) =>
  Option.exists(DateTime.make({ year, month, day }), (date) => {
    const parts = DateTime.toPartsUtc(date);
    return parts.year === year && parts.month === month && parts.day === day;
  });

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
  const instant = DateTime.make(
    `${groups["year"]}-${groups["month"]}-${groups["day"]}T${groups["hour"]}:${groups["minute"]}:${groups["second"] ?? "00"}${offset}`
  );
  if (Option.isNone(instant)) {
    return undefined;
  }
  const shownZone = Option.isSome(named) ? named : ownerZone;
  const zoneIsUnknown = asked !== undefined && Option.isNone(named);
  if (zoneIsUnknown || Option.isNone(shownZone)) {
    const shownOffset = offset === "Z" ? "+00:00" : offset;
    return {
      date: dateTextOf(clock),
      time: clock.time,
      label: asked === undefined ? shownOffset : `${shownOffset} ${asked}`,
    };
  }
  return shownInZone(
    wallClockInZone(instant.value, shownZone.value),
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
  return groups === undefined || /[1-9]/u.test(groups["fraction"] ?? "")
    ? undefined
    : shownOfInput(groups, settings);
};

const withLabel = (text: string, label: string | undefined) =>
  label === undefined ? text : `${text} ${label}`;

const fullTextOf = ({ date, time, label }: ShownTime) =>
  withLabel(time === undefined ? date : `${date} ${time}`, label);

const zoneLabelOf = ({ ownerZone, zoneName }: TimeSettings) => {
  const named = namedZoneOf(zoneName);
  if (Option.isSome(named)) {
    return sameZone(named.value, ownerZone)
      ? undefined
      : DateTime.zoneToString(named.value);
  }
  return shownZoneName(zoneName);
};

const unplacedTextOf = (
  value: unknown,
  settings: TimeSettings,
  asInput: (value: unknown) => string
) => withLabel(asInput(value), zoneLabelOf(settings));

export const shownTimeText = (
  value: unknown,
  settings: TimeSettings,
  asInput: (value: unknown) => string
) => {
  const shown = shownTimeOf(value, settings);
  return shown === undefined
    ? unplacedTextOf(value, settings, asInput)
    : fullTextOf(shown);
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
    shown === undefined
      ? unplacedTextOf(value, settings, asInput)
      : fullTextOf(shown);
  return `${textOf(first, from)} - ${textOf(second, to)}`;
};
