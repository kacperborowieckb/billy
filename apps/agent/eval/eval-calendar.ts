import { DateTime, Option } from "effect";

import { textResult } from "../control/fake-mcp-options.ts";
import { createFakeMcpServer } from "../control/fake-mcp-server.ts";
import { fakeCalendarTools } from "../control/mcp-flow/fake-calendar-tools.ts";
import { instantOfLocalDueTime } from "../src/time/local-due-time.ts";
import { namedTimeZone } from "../src/time/time-zone.ts";
import type { SeedCalendarEvent } from "./eval-contract.ts";
import { localDueTimeAfterDays } from "./owner-clock.ts";

export interface EvalCalendarEvent {
  readonly id: string;
  readonly summary: string;
  readonly start: { readonly dateTime: string };
  readonly end: { readonly dateTime: string };
  readonly location?: string;
}

const ownerZoneOf = (timeZone: string | undefined) =>
  Option.fromUndefinedOr(timeZone).pipe(
    Option.flatMap(namedTimeZone),
    Option.getOrElse(() => DateTime.zoneMakeNamedUnsafe("UTC"))
  );

export const eventsOfThisWeek = (
  events: readonly SeedCalendarEvent[],
  timeZone: string | undefined,
  now: DateTime.Utc
): readonly EvalCalendarEvent[] => {
  const zone = ownerZoneOf(timeZone);
  const monday = DateTime.toUtc(
    DateTime.startOf(DateTime.setZone(now, zone), "week", { weekStartsOn: 1 })
  );
  const momentOf = (days: number, time: string) => ({
    dateTime: DateTime.formatIsoOffset(
      DateTime.setZone(
        Option.getOrThrow(
          instantOfLocalDueTime(
            localDueTimeAfterDays(monday, zone, { days, time }),
            zone
          )
        ),
        zone
      )
    ),
  });
  return events
    .toSorted(
      (one, other) =>
        one.daysAfterMonday - other.daysAfterMonday ||
        one.from.localeCompare(other.from)
    )
    .map(({ title, daysAfterMonday, from, to, place }, position) => ({
      id: `evt-${position + 1}`,
      summary: title,
      start: momentOf(daysAfterMonday, from),
      end: momentOf(daysAfterMonday, to),
      ...(place === undefined ? {} : { location: place }),
    }));
};

const isInRange =
  ({ startTime, endTime }: Record<string, unknown>) =>
  ({ start, end }: EvalCalendarEvent) =>
    (typeof startTime !== "string" ||
      Date.parse(end.dateTime) > Date.parse(startTime)) &&
    (typeof endTime !== "string" ||
      Date.parse(start.dateTime) < Date.parse(endTime));

const answerFrom =
  (events: readonly EvalCalendarEvent[]) =>
  (name: string, args: Record<string, unknown>) => {
    switch (name) {
      case "list_events": {
        return textResult(
          JSON.stringify({ events: events.filter(isInRange(args)) })
        );
      }
      case "list_calendars": {
        return textResult(
          JSON.stringify({
            calendars: [{ id: "primary", summary: "Personal" }],
          })
        );
      }
      case "get_event": {
        const event = events.find(({ id }) => id === args["eventId"]);
        return event === undefined
          ? textResult("No such event", true)
          : textResult(JSON.stringify(event));
      }
      default: {
        return textResult(`The Eval calendar has no ${name}`, true);
      }
    }
  };

export const createEvalCalendar = (events: readonly EvalCalendarEvent[]) => {
  const server = createFakeMcpServer({
    tools: fakeCalendarTools,
    answerTool: answerFrom(events),
  });
  server.speakModernEra(true);
  return server;
};
