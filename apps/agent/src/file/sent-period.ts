import { DateTime, Effect, Option, Schema } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";

export const LocalDaySchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/u))
);

const startOfDay = (day: string, timeZone: DateTime.TimeZone) =>
  DateTime.make(`${day}T00:00:00Z`).pipe(
    Option.filter((instant) => DateTime.formatIso(instant).startsWith(day)),
    Option.flatMap((instant) =>
      DateTime.makeZoned(DateTime.toPartsUtc(instant), {
        timeZone,
        adjustForTimeZone: true,
        disambiguation: "later",
      })
    ),
    Option.match({
      onNone: () =>
        Effect.fail(
          new ToolFailed({ message: `${day} is not a day of the calendar.` })
        ),
      onSome: Effect.succeed,
    })
  );

const isoOf = (instant: DateTime.DateTime) =>
  DateTime.formatIso(DateTime.toUtc(instant));

export interface SentDays {
  readonly sentFrom?: string | undefined;
  readonly sentTo?: string | undefined;
}

export const sentPeriodOf = Effect.fnUntraced(function* sentPeriodOf(
  { sentFrom, sentTo }: SentDays,
  timeZone: Option.Option<DateTime.TimeZone.Named>
) {
  const zone = Option.getOrElse(timeZone, () =>
    DateTime.zoneMakeNamedUnsafe("UTC")
  );
  return {
    from:
      sentFrom === undefined
        ? undefined
        : isoOf(yield* startOfDay(sentFrom, zone)),
    before:
      sentTo === undefined
        ? undefined
        : isoOf(DateTime.add(yield* startOfDay(sentTo, zone), { days: 1 })),
  };
});
