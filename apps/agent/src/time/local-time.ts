import { DateTime } from "effect";
import type { Option } from "effect";

import { setTimeZoneCall } from "../settings/settings-names.ts";

const weekdayNames = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const twoDigits = (value: number) => String(value).padStart(2, "0");

export const isoDayOf = (
  instant: DateTime.Utc,
  timeZone: DateTime.TimeZone
) => {
  const { year, month, day } = DateTime.toParts(
    DateTime.setZone(instant, timeZone)
  );
  return `${year}-${twoDigits(month)}-${twoDigits(day)}`;
};

export const localDayOf = (
  instant: DateTime.Utc,
  timeZone: DateTime.TimeZone
) => {
  const { weekDay } = DateTime.toParts(DateTime.setZone(instant, timeZone));
  return `${weekdayNames[weekDay]} ${isoDayOf(instant, timeZone)}`;
};

export const localMinuteOf = (
  instant: DateTime.Utc,
  timeZone: DateTime.TimeZone
) => {
  const { hour, minute } = DateTime.toParts(
    DateTime.setZone(instant, timeZone)
  );
  return `${isoDayOf(instant, timeZone)} ${twoDigits(hour)}:${twoDigits(minute)}`;
};

export const localTimeOf = (
  instant: DateTime.Utc,
  timeZone: DateTime.TimeZone
) => {
  const local = DateTime.setZone(instant, timeZone);
  const { hour, minute } = DateTime.toParts(local);
  return `${localDayOf(instant, timeZone)}, ${twoDigits(hour)}:${twoDigits(minute)}`;
};

export const shortLocalTimeOf = (
  instant: DateTime.Utc,
  timeZone: DateTime.TimeZone
) => {
  const local = DateTime.setZone(instant, timeZone);
  const { hour, minute, weekDay } = DateTime.toParts(local);
  return `${weekdayNames[weekDay]?.slice(0, 3)} ${twoDigits(hour)}:${twoDigits(minute)}`;
};

export const timeZoneNotKnownText = `The time zone of the Owner is not known, so you do not know their local date or time. Before you do anything that depends on it, ask the Owner where they live or for their time zone. When they tell you, call ${setTimeZoneCall}.`;

export const currentTimeText = (
  instant: DateTime.Utc,
  timeZone: Option.Option<DateTime.TimeZone.Named>
) =>
  timeZone._tag === "None"
    ? timeZoneNotKnownText
    : `Current local time of the Owner: ${localTimeOf(instant, timeZone.value)} (time zone ${DateTime.zoneToString(timeZone.value)}).`;
