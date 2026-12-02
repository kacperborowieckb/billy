import { Option, Schema } from "effect";

const WhenSchema = Schema.Struct({
  dateTime: Schema.optionalKey(Schema.String),
  date: Schema.optionalKey(Schema.String),
});

const DatedRecordSchema = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Json)
);

const decodeRecord = Schema.decodeUnknownOption(DatedRecordSchema);
const decodeWhen = Schema.decodeUnknownOption(WhenSchema);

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

const localDateTimePattern =
  /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})(?:T(?<time>\d{2}:\d{2})(?:[^Z+-]*)(?<offset>Z|[+-]\d{2}:\d{2})?)?/u;

const shownWhenOf = (text: string) => {
  const parts = localDateTimePattern.exec(text)?.groups;
  if (parts === undefined) {
    return Option.none<string>();
  }
  const year = Number(parts["year"]);
  const monthIndex = Number(parts["month"]) - 1;
  const day = Number(parts["day"]);
  const weekday =
    weekdays[new Date(Date.UTC(year, monthIndex, day)).getUTCDay()];
  const month = months[monthIndex];
  if (weekday === undefined || month === undefined) {
    return Option.none<string>();
  }
  const dateText = `${weekday} ${day} ${month}`;
  const { time, offset } = parts;
  if (time === undefined) {
    return Option.some(dateText);
  }
  const shownOffset = offset === "Z" ? "+00:00" : offset;
  return Option.some(
    [dateText, time, shownOffset].filter((part) => part !== undefined).join(" ")
  );
};

export const shownWhenIn = (
  resultText: string,
  field: string
): Option.Option<string> =>
  decodeRecord(resultText).pipe(
    Option.flatMap((record) => decodeWhen(record[field])),
    Option.flatMap(({ dateTime, date }) =>
      Option.fromNullishOr(dateTime ?? date)
    ),
    Option.flatMap(shownWhenOf)
  );
