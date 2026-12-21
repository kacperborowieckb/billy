import { DateTime, Effect, Option, Schema } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { readForOwner } from "../mcp/mcp-owner-read.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import { daysOfCalendarAhead } from "./quiet-look-values.ts";

export const calendarConnection = "google_calendar";

const listEventsTool = "list_events";

const CalendarEventSchema = Schema.Struct({
  id: Schema.String,
  recurringEventId: Schema.optionalKey(Schema.String),
  summary: Schema.String,
  start: Schema.Union([
    Schema.Struct({ dateTime: Schema.String }),
    Schema.Struct({ date: Schema.String }),
  ]),
});

const decodeListedEvents = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Struct({ events: Schema.Array(Schema.Unknown) }))
);

const decodeEvent = Schema.decodeUnknownOption(CalendarEventSchema);

export interface CalendarEvent {
  readonly id: string;
  readonly repeats: boolean;
  readonly summary: string;
  readonly startsAt: DateTime.Utc;
}

const startOf = (
  start: (typeof CalendarEventSchema.Type)["start"],
  timeZone: DateTime.TimeZone
) =>
  "dateTime" in start
    ? DateTime.make(start.dateTime).pipe(Option.map(DateTime.toUtc))
    : DateTime.makeZoned(start.date, {
        timeZone,
        adjustForTimeZone: true,
      }).pipe(Option.map(DateTime.toUtc));

export const calendarEventsOfText = (
  text: string,
  timeZone: DateTime.TimeZone
): readonly CalendarEvent[] =>
  Option.toArray(decodeListedEvents(text))
    .flatMap(({ events }) => events)
    .flatMap((listed) => Option.toArray(decodeEvent(listed)))
    .flatMap(({ id, recurringEventId, summary, start }) =>
      Option.toArray(startOf(start, timeZone)).map((startsAt) => ({
        id: recurringEventId ?? id,
        repeats: recurringEventId !== undefined,
        summary,
        startsAt,
      }))
    )
    .filter(
      ({ id }, index, events) =>
        events.findIndex((event) => event.id === id) === index
    );

interface CalendarRead {
  readonly services: McpToolServices;
  readonly behavior: BehaviorConfig;
  readonly eventId: string;
  readonly timeZone: DateTime.TimeZone;
}

export const comingCalendarEvents = Effect.fnUntraced(
  function* comingCalendarEvents({
    services,
    behavior,
    eventId,
    timeZone,
  }: CalendarRead) {
    if (services.states.get(calendarConnection) !== "ready") {
      return [];
    }
    const now = yield* DateTime.now;
    const text = yield* readForOwner(
      {
        services,
        eventId,
        deadlineMillis:
          DateTime.toEpochMillis(now) +
          behavior.mcpConnectTimeoutMillis +
          behavior.mcpCallTimeoutMillis,
      },
      {
        connection: calendarConnection,
        tool: listEventsTool,
        arguments: {
          startTime: DateTime.formatIso(now),
          endTime: DateTime.formatIso(
            DateTime.add(now, { days: daysOfCalendarAhead })
          ),
        },
      }
    );
    return Option.match(text, {
      onNone: (): readonly CalendarEvent[] => [],
      onSome: (listed) => calendarEventsOfText(listed, timeZone),
    });
  },
  Effect.catchCause((cause) =>
    Effect.logWarning("A Quiet Look could not read the calendar", cause).pipe(
      Effect.as<readonly CalendarEvent[]>([])
    )
  )
);
