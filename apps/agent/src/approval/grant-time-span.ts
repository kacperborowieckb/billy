import { DateTime, Duration, Option, Predicate } from "effect";

import { namedTimeZone } from "../time/time-zone.ts";

export const minutesInDay = 24 * 60;

type Arguments = Readonly<Record<string, unknown>>;

export interface TimeArguments {
  readonly argument: string;
  readonly end: string;
  readonly zoneArgument?: string | undefined;
}

const inputTimePattern =
  /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})(?:T(?<hour>\d{2}):(?<minute>\d{2})(?::(?<second>\d{2})(?:\.\d+)?)?(?<offset>Z|[+-]\d{2}:\d{2})?)?$/u;

const zoneOfCall = (
  args: Arguments,
  zoneArgument: string | undefined,
  ownerZone: Option.Option<DateTime.TimeZone>
) => {
  const named = zoneArgument === undefined ? undefined : args[zoneArgument];
  if (named === undefined) {
    return ownerZone;
  }
  return Predicate.isString(named)
    ? namedTimeZone(named)
    : Option.none<DateTime.TimeZone>();
};

const instantOf = (
  value: unknown,
  zone: Option.Option<DateTime.TimeZone>
): Option.Option<DateTime.Utc> => {
  const groups = Predicate.isString(value)
    ? inputTimePattern.exec(value)?.groups
    : undefined;
  if (groups === undefined) {
    return Option.none();
  }
  if (groups["offset"] !== undefined) {
    return DateTime.make(value as string).pipe(Option.map(DateTime.toUtc));
  }
  return Option.flatMap(zone, (timeZone) =>
    DateTime.makeZoned(
      {
        year: Number(groups["year"]),
        month: Number(groups["month"]),
        day: Number(groups["day"]),
        hour: Number(groups["hour"] ?? 0),
        minute: Number(groups["minute"] ?? 0),
        second: Number(groups["second"] ?? 0),
      },
      { timeZone, adjustForTimeZone: true }
    ).pipe(Option.map(DateTime.toUtc))
  );
};

export interface LocalSpan {
  readonly start: DateTime.Utc;
  readonly end: DateTime.Utc;
  readonly weekday: number;
  readonly startMinute: number;
  readonly endMinute: number;
}

const localDayKey = (parts: DateTime.DateTime.PartsWithWeekday) =>
  `${parts.year}-${parts.month}-${parts.day}`;

export const localSpanOf = (
  args: Arguments,
  {
    argument,
    end,
    zoneArgument,
  }: {
    readonly argument: string;
    readonly end: string;
    readonly zoneArgument?: string | undefined;
  },
  ownerZone: Option.Option<DateTime.TimeZone>
): Option.Option<LocalSpan> =>
  Option.gen(function* localSpan() {
    const owner = yield* ownerZone;
    const callZone = zoneOfCall(args, zoneArgument, ownerZone);
    const start = yield* instantOf(args[argument], callZone);
    const finish = yield* instantOf(args[end], callZone);
    if (DateTime.isLessThan(finish, start)) {
      return yield* Option.none();
    }
    const startParts = DateTime.toParts(DateTime.setZone(start, owner));
    const endParts = DateTime.toParts(DateTime.setZone(finish, owner));
    const startMinute = startParts.hour * 60 + startParts.minute;
    const endMinute = endParts.hour * 60 + endParts.minute;
    const sameDay = localDayKey(startParts) === localDayKey(endParts);
    const endsAtNextMidnight =
      !sameDay &&
      endMinute === 0 &&
      DateTime.toEpochMillis(finish) - DateTime.toEpochMillis(start) <=
        Duration.toMillis(Duration.days(1));
    if (!sameDay && !endsAtNextMidnight) {
      return yield* Option.none();
    }
    return {
      start,
      end: finish,
      weekday: startParts.weekDay,
      startMinute,
      endMinute: sameDay ? endMinute : minutesInDay,
    };
  });
