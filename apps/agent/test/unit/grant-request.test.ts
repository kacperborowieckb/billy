import { Result } from "effect";
import { describe, expect, it } from "vitest";

import { calendarCatalogEntry } from "../../control/mcp-flow/calendar-profile-entry.ts";
import { fakeCalendars } from "../../control/mcp-flow/fake-calendar.ts";
import type { DeclaredBound } from "../../src/approval/grant-bound.ts";
import { checkedBoundsOf } from "../../src/approval/grant-request.ts";
import type { RequestedBounds } from "../../src/approval/grant-request.ts";
import { daysNamedInWords } from "../../src/approval/weekday-words.ts";
import { mcpCatalogProblems } from "../../src/mcp/mcp-catalog.ts";
import { containersNamed } from "../../src/mcp/mcp-grant-request.ts";
import googleCalendar from "../../src/mcp/profiles/google_calendar.json" with { type: "json" };

const declared: Readonly<Record<string, DeclaredBound>> = {
  calendarId: { kind: "container", label: "calendar" },
  startTime: { kind: "timeWindow", end: "endTime", timeZone: "timeZone" },
  summary: { kind: "exactValues", label: "title" },
  attendees: { kind: "exactValues", label: "guests", itemField: "email" },
  seats: { kind: "numberRange", label: "seats" },
};

const yogaWords =
  "Always let Billy add Yoga to Personal on Tuesdays and Thursdays from 17:00 to 21:00";

const tuesdayYoga: RequestedBounds = {
  calendarId: { name: "Personal" },
  startTime: { days: ["Tue", "Thu"], from: "17:00", to: "21:00" },
  summary: { values: ["Yoga"] },
};

const checked = (requested: RequestedBounds, words = yogaWords) =>
  checkedBoundsOf(declared, requested, words);

const failureOf = (requested: RequestedBounds, words = yogaWords) =>
  Result.match(checked(requested, words), {
    onFailure: (reason) => reason,
    onSuccess: () => "checked",
  });

describe("the bounds of a wider Grant from the Owner's words", () => {
  it("hold each value that the Owner wrote", () => {
    expect(Result.getOrThrow(checked(tuesdayYoga))).toEqual([
      {
        _tag: "ContainerName",
        container: {
          argument: "calendarId",
          label: "calendar",
          name: "Personal",
        },
      },
      {
        _tag: "Bound",
        bound: {
          _tag: "WeeklyTime",
          argument: "startTime",
          end: "endTime",
          zoneArgument: "timeZone",
          days: [2, 4],
          fromMinute: 17 * 60,
          toMinute: 21 * 60,
        },
      },
      {
        _tag: "Bound",
        bound: {
          _tag: "ExactValues",
          argument: "summary",
          label: "title",
          values: ["Yoga"],
        },
      },
      {
        _tag: "Bound",
        bound: {
          _tag: "ExactValues",
          argument: "attendees",
          label: "guests",
          itemField: "email",
          values: [],
        },
      },
      {
        _tag: "Bound",
        bound: {
          _tag: "ExactValues",
          argument: "seats",
          label: "seats",
          values: [],
        },
      },
    ]);
  });

  it.each([
    {
      case: "a title",
      requested: { ...tuesdayYoga, summary: { values: ["Yoga", "Gym"] } },
      reason: 'title "Gym" is not in the words',
    },
    {
      case: "a calendar",
      requested: { ...tuesdayYoga, calendarId: { name: "Work" } },
      reason: 'calendar "Work" is not in the words',
    },
    {
      case: "a day",
      requested: {
        ...tuesdayYoga,
        startTime: { days: ["Tue", "Wed"], from: "17:00", to: "21:00" },
      },
      reason: "The day Wed is not in the words",
    },
    {
      case: "a time",
      requested: {
        ...tuesdayYoga,
        startTime: { days: ["Tue"], from: "06:00", to: "21:00" },
      },
      reason: "The time 06:00 is not in the words",
    },
    {
      case: "a guest",
      requested: {
        ...tuesdayYoga,
        attendees: { values: ["eve@example.com"] },
      },
      reason: 'guests "eve@example.com" is not in the words',
    },
    {
      case: "a number",
      requested: { ...tuesdayYoga, seats: { minimum: 1, maximum: 9 } },
      reason: "seats 1 is not in the words",
    },
    {
      case: "a distance ahead",
      requested: { ...tuesdayYoga, startTime: { daysAhead: 30 } },
      reason: "30 days ahead is not in the words",
    },
  ])("refuse $case that the Owner did not write", ({ requested, reason }) => {
    expect(failureOf(requested as RequestedBounds)).toContain(reason);
  });

  it("refuse a bound on an argument that the profile does not declare, and a missing time bound", () => {
    expect(
      failureOf({ ...tuesdayYoga, description: { values: ["Yoga"] } })
    ).toBe(
      "A Grant cannot bound description. It can bound: calendarId, startTime, summary, attendees, seats"
    );
    const { startTime: _time, ...noTime } = tuesdayYoga;
    expect(failureOf(noTime)).toBe(
      "startTime needs { days, from, to } or { daysAhead }"
    );
    expect(
      failureOf({
        ...tuesdayYoga,
        startTime: { days: ["Tue"], from: "21:00", to: "17:00" },
      })
    ).toBe("startTime needs from before to on the same day");
    expect(failureOf({ ...tuesdayYoga, summary: { name: "Yoga" } })).toBe(
      "summary needs { values }"
    );
  });

  it("read weeks, 12-hour times, number ranges, and Polish day names", () => {
    expect(
      failureOf(
        {
          ...tuesdayYoga,
          startTime: { daysAhead: 14 },
          seats: { minimum: 2, maximum: 4 },
        },
        "Always add Yoga to Personal up to 2 weeks ahead, for 2 to 4 seats"
      )
    ).toBe("checked");
    expect(
      failureOf(
        {
          ...tuesdayYoga,
          startTime: { days: ["Mon", "Fri"], from: "17:00", to: "21:00" },
        },
        "Always add Yoga to Personal on weekdays 5pm to 9pm"
      )
    ).toBe("checked");
    expect([...daysNamedInWords("zawsze we wtorki i w środę")]).toEqual([2, 3]);
    expect([...daysNamedInWords("every day")]).toHaveLength(7);
    expect([...daysNamedInWords("this month")]).toEqual([]);
  });
});

const calendarLookup = {
  tool: "list_calendars",
  items: ["calendars"],
  id: "id",
  name: "summary",
  nextPage: "nextPageToken",
} as const;

const withLookup = (tool: string) => ({
  ...googleCalendar,
  tools: googleCalendar.tools.map((entry) =>
    entry.name === "create_event"
      ? {
          ...entry,
          grantBounds: {
            ...entry.grantBounds,
            calendarId: {
              kind: "container",
              label: "calendar",
              lookup: { ...calendarLookup, tool },
            },
          },
        }
      : entry
  ),
});

describe("the container lookup of a wider Grant", () => {
  it("finds one container by its name, in any case", () => {
    expect(
      containersNamed(calendarLookup, { calendars: fakeCalendars }, "personal")
    ).toEqual(Result.succeed([{ id: "primary", name: "Personal" }]));
  });

  it("gives every container with the name, and none for an unknown name", () => {
    expect(
      Result.getOrThrow(
        containersNamed(calendarLookup, { calendars: fakeCalendars }, "Family")
      )
    ).toHaveLength(2);
    expect(
      containersNamed(calendarLookup, { calendars: fakeCalendars }, "Work")
    ).toEqual(Result.succeed([]));
  });

  it("names the parent when the profile declares one", () => {
    expect(
      containersNamed(
        { ...calendarLookup, parent: "owner" },
        { calendars: [{ id: "a", summary: "Tasks", owner: "Home" }] },
        "Tasks"
      )
    ).toEqual(Result.succeed([{ id: "a", name: "Tasks in Home" }]));
  });

  it("refuses an unreadable result and a list with more pages", () => {
    expect(containersNamed(calendarLookup, { items: [] }, "Personal")).toEqual(
      Result.fail("unreadable")
    );
    expect(
      containersNamed(
        calendarLookup,
        { calendars: fakeCalendars, nextPageToken: "next" },
        "Personal"
      )
    ).toEqual(Result.fail("incomplete"));
  });

  it("is declared on the calendar profile, and the catalog refuses a lookup tool that is not a pinned read", () => {
    expect(
      calendarCatalogEntry.tools.find(({ name }) => name === "create_event")
        ?.grantBounds?.["calendarId"]
    ).toMatchObject({ lookup: { tool: "list_calendars" } });
    expect(mcpCatalogProblems([withLookup("list_calendars")])).toEqual([]);
    expect(mcpCatalogProblems([withLookup("delete_event")])).toEqual([
      "google_calendar declares a container lookup for calendarId of create_event with delete_event, which is not a pinned read tool",
    ]);
  });
});
