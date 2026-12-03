import { Option } from "effect";
import type { DateTime } from "effect";
import { describe, expect, it } from "vitest";

import { calendarCatalogEntry } from "../../control/mcp-flow/calendar-profile-entry.ts";
import {
  mcpApprovalSummaryOf,
  mcpShortLineOf,
} from "../../src/mcp/mcp-approval-summary.ts";
import {
  mcpCatalogEntryOf,
  mcpCatalogProblems,
} from "../../src/mcp/mcp-catalog.ts";
import { namedTimeZone } from "../../src/time/time-zone.ts";

const warsaw: Option.Option<DateTime.TimeZone> = namedTimeZone("Europe/Warsaw");
const noOwnerZone = Option.none<DateTime.TimeZone>();

const shortLineOf = (
  tool: string,
  args: Record<string, unknown>,
  ownerZone = warsaw
) =>
  Option.getOrUndefined(
    mcpShortLineOf({
      entry: calendarCatalogEntry,
      toolName: tool,
      args,
      ownerZone,
    })
  );

describe("the Short line of a calendar call", () => {
  it("shortens the fixed words and keeps each value", () => {
    const args = {
      summary: "Gym",
      startTime: "2026-12-03T08:00:00",
      endTime: "2026-12-03T10:00:00",
    };

    expect(shortLineOf("create_event", args)).toBe(
      'Google Calendar: create "Gym" Thu 3 Dec 08:00-10:00'
    );
    expect(
      mcpApprovalSummaryOf(calendarCatalogEntry, "create_event", args)
    ).toBe(
      'Google Calendar: create event "Gym" from "2026-12-03T08:00:00" to "2026-12-03T10:00:00"'
    );
  });

  it.each([
    {
      name: "guests",
      args: {
        summary: "Gym",
        startTime: "2026-12-03T08:00:00",
        endTime: "2026-12-03T10:00:00",
        attendeeEmails: ["ana@example.com", "bo@example.com"],
      },
      line: 'Google Calendar: create "Gym" Thu 3 Dec 08:00-10:00, guests "ana@example.com" and 1 more',
    },
    {
      name: "another calendar",
      args: {
        summary: "Gym",
        startTime: "2026-12-03T08:00:00",
        endTime: "2026-12-03T10:00:00",
        calendarId: "team@group.calendar.example",
      },
      line: 'Google Calendar: create "Gym" Thu 3 Dec 08:00-10:00 on "team@group.calendar.example"',
    },
    {
      name: "a notification level",
      args: {
        summary: "Gym",
        startTime: "2026-12-03T08:00:00",
        endTime: "2026-12-03T10:00:00",
        notificationLevel: "ALL",
      },
      line: 'Google Calendar: create "Gym" Thu 3 Dec 08:00-10:00, notify "ALL"',
    },
    {
      name: "every optional part",
      args: {
        summary: "Gym",
        startTime: "2026-12-03T08:00:00",
        endTime: "2026-12-03T10:00:00",
        calendarId: "team",
        attendees: [{ email: "ana@example.com" }],
        notificationLevel: "NONE",
      },
      line: 'Google Calendar: create "Gym" Thu 3 Dec 08:00-10:00 on "team", guests "ana@example.com", notify "NONE"',
    },
  ])("shows $name when its argument is present", ({ args, line }) => {
    expect(shortLineOf("create_event", args)).toBe(line);
  });

  it("shows each changed part of an update", () => {
    expect(
      shortLineOf("update_event", {
        eventId: "evt-1",
        summary: "Gym",
        startTime: "2026-12-03T09:00:00",
        removedAttendeeEmails: ["ana@example.com"],
      })
    ).toBe(
      'Google Calendar: update "evt-1", title "Gym", start Thu 3 Dec 09:00, remove guests "ana@example.com"'
    );
  });

  it("shortens a delete and an answer", () => {
    expect(shortLineOf("delete_event", { eventId: "evt-1" })).toBe(
      'Google Calendar: delete "evt-1"'
    );
    expect(
      shortLineOf("respond_to_event", {
        eventId: "evt-1",
        responseStatus: "accepted",
      })
    ).toBe('Google Calendar: respond "accepted" to "evt-1"');
  });

  it("has no Short line for a tool with no short form", () => {
    expect(shortLineOf("list_events", {})).toBeUndefined();
  });
});

interface RangeCall {
  readonly startTime: string;
  readonly endTime: string;
  readonly extra?: Record<string, unknown>;
  readonly ownerZone?: Option.Option<DateTime.TimeZone>;
}

const rangeOf = ({
  startTime,
  endTime,
  extra = {},
  ownerZone = warsaw,
}: RangeCall) =>
  shortLineOf(
    "create_event",
    { summary: "Gym", startTime, endTime, ...extra },
    ownerZone
  );

describe("the local times of a Short line", () => {
  it.each([
    {
      name: "a time with no zone, as the input has it",
      start: "2026-12-03T08:00:00",
      end: "2026-12-03T10:00:00",
      extra: {},
      line: 'create "Gym" Thu 3 Dec 08:00-10:00',
    },
    {
      name: "a time with an offset in the zone of the Owner",
      start: "2026-12-03T07:00:00Z",
      end: "2026-12-03T09:00:00Z",
      extra: {},
      line: 'create "Gym" Thu 3 Dec 08:00-10:00',
    },
    {
      name: "a time with an offset that moves the day",
      start: "2026-12-03T23:30:00-05:00",
      end: "2026-12-04T00:30:00-05:00",
      extra: {},
      line: 'create "Gym" Fri 4 Dec 05:30-06:30',
    },
    {
      name: "the zone of the Owner named in the call",
      start: "2026-12-03T08:00:00",
      end: "2026-12-03T10:00:00",
      extra: { timeZone: "Europe/Warsaw" },
      line: 'create "Gym" Thu 3 Dec 08:00-10:00',
    },
    {
      name: "another named zone",
      start: "2026-12-03T08:00:00",
      end: "2026-12-03T10:00:00",
      extra: { timeZone: "Europe/London" },
      line: 'create "Gym" Thu 3 Dec 08:00-10:00 Europe/London',
    },
    {
      name: "an offset and another named zone",
      start: "2026-12-03T08:00:00+00:00",
      end: "2026-12-03T10:00:00+00:00",
      extra: { timeZone: "America/New_York" },
      line: 'create "Gym" Thu 3 Dec 03:00-05:00 America/New_York',
    },
    {
      name: "a zone that code does not know",
      start: "2026-12-03T08:00:00",
      end: "2026-12-03T10:00:00",
      extra: { timeZone: "Mars/Olympus" },
      line: 'create "Gym" Thu 3 Dec 08:00-10:00 "Mars/Olympus"',
    },
    {
      name: "a range over two days",
      start: "2026-12-03T22:00:00",
      end: "2026-12-04T02:00:00",
      extra: {},
      line: 'create "Gym" Thu 3 Dec 22:00 - Fri 4 Dec 02:00',
    },
    {
      name: "a day with no time",
      start: "2026-12-03",
      end: "2026-12-04",
      extra: {},
      line: 'create "Gym" Thu 3 Dec - Fri 4 Dec',
    },
    {
      name: "a text that is no time",
      start: "tomorrow",
      end: "2026-12-04T02:00:00",
      extra: {},
      line: 'create "Gym" "tomorrow" - Fri 4 Dec 02:00',
    },
  ])("shows $name", ({ start, end, extra, line }) => {
    expect(rangeOf({ startTime: start, endTime: end, extra })).toBe(
      `Google Calendar: ${line}`
    );
  });

  it("shows the offset as the input has it when code knows no zone of the Owner", () => {
    expect(
      rangeOf({
        startTime: "2026-12-03T08:00:00+01:00",
        endTime: "2026-12-03T10:00:00+01:00",
        ownerZone: noOwnerZone,
      })
    ).toBe('Google Calendar: create "Gym" Thu 3 Dec 08:00-10:00 +01:00');
  });

  it("shows a named zone when code knows no zone of the Owner", () => {
    expect(
      rangeOf({
        startTime: "2026-12-03T08:00:00",
        endTime: "2026-12-03T10:00:00",
        ownerZone: noOwnerZone,
      })
    ).toBe('Google Calendar: create "Gym" Thu 3 Dec 08:00-10:00');
    expect(
      rangeOf({
        startTime: "2026-12-03T08:00:00",
        endTime: "2026-12-03T10:00:00",
        extra: { timeZone: "Europe/Warsaw" },
        ownerZone: noOwnerZone,
      })
    ).toBe('Google Calendar: create "Gym" Thu 3 Dec 08:00-10:00 Europe/Warsaw');
  });

  it("keeps the seconds of a time that has them", () => {
    expect(
      rangeOf({
        startTime: "2026-12-03T08:00:45",
        endTime: "2026-12-03T10:00:00",
      })
    ).toBe('Google Calendar: create "Gym" Thu 3 Dec 08:00:45-10:00');
    expect(
      rangeOf({
        startTime: "2026-12-03T07:00:45Z",
        endTime: "2026-12-03T09:00:00Z",
      })
    ).toBe('Google Calendar: create "Gym" Thu 3 Dec 08:00:45-10:00');
  });

  it("shows a time that has a fraction of a second as the input has it", () => {
    expect(
      rangeOf({
        startTime: "2026-12-03T08:00:00.500Z",
        endTime: "2026-12-03T10:00:00.000Z",
      })
    ).toBe(
      'Google Calendar: create "Gym" "2026-12-03T08:00:00.500Z" - Thu 3 Dec 11:00'
    );
  });

  it("keeps the named zone beside a time that has a fraction of a second", () => {
    expect(
      rangeOf({
        startTime: "2026-12-03T08:00:00.500Z",
        endTime: "2026-12-03T10:00:00Z",
        extra: { timeZone: "America/New_York" },
      })
    ).toBe(
      'Google Calendar: create "Gym" "2026-12-03T08:00:00.500Z" America/New_York - Thu 3 Dec 05:00 America/New_York'
    );
  });

  it("shows an unknown zone beside a time with an offset", () => {
    expect(
      rangeOf({
        startTime: "2026-12-03T08:00:00Z",
        endTime: "2026-12-03T10:00:00Z",
        extra: { timeZone: "Mars/Olympus" },
      })
    ).toBe(
      'Google Calendar: create "Gym" Thu 3 Dec 08:00-10:00 +00:00 "Mars/Olympus"'
    );
  });

  it("shows ... for a time that the call does not give", () => {
    expect(shortLineOf("create_event", { summary: "Gym" })).toBe(
      'Google Calendar: create "Gym" ... - ...'
    );
  });
});

describe("a time mark over a list", () => {
  it("counts the other items as the long line does", () => {
    const entry = mcpCatalogEntryOf({
      catalogId: "test_server",
      displayName: "Test server",
      description: "A test server.",
      serverUrl: "https://example.com/mcp",
      tools: [
        {
          name: "plan",
          riskClass: "needsApproval",
          summary: "plan {times}",
          shortSummary: "plan {time:times}",
        },
      ],
    });

    expect(
      Option.getOrUndefined(
        mcpShortLineOf({
          entry,
          toolName: "plan",
          args: { times: ["2026-12-03T08:00:00", "2026-12-04T08:00:00"] },
          ownerZone: warsaw,
        })
      )
    ).toBe("Test server: plan Thu 3 Dec 08:00 and 1 more");
  });
});

describe("a time range over two lists", () => {
  it("counts the start list and the end list apart", () => {
    const entry = mcpCatalogEntryOf({
      catalogId: "test_server",
      displayName: "Test server",
      description: "A test server.",
      serverUrl: "https://example.com/mcp",
      tools: [
        {
          name: "plan",
          riskClass: "needsApproval",
          summary: "plan from {starts} to {ends}",
          shortSummary: "plan {range:starts-ends}",
        },
      ],
    });

    expect(
      Option.getOrUndefined(
        mcpShortLineOf({
          entry,
          toolName: "plan",
          args: {
            starts: ["2026-12-03T08:00:00", "2026-12-04T08:00:00"],
            ends: [
              "2026-12-03T10:00:00",
              "2026-12-04T10:00:00",
              "2026-12-05T10:00:00",
            ],
          },
          ownerZone: warsaw,
        })
      )
    ).toBe(
      "Test server: plan Thu 3 Dec 08:00-10:00 (starts and 1 more, ends and 2 more)"
    );
  });
});

describe("the short forms of the catalog check", () => {
  const entry = {
    catalogId: "test_server",
    displayName: "Test server",
    description: "A test server.",
    serverUrl: "https://example.com/mcp",
  };

  const problemsOf = (tool: Record<string, unknown>) =>
    mcpCatalogProblems([
      {
        ...entry,
        tools: [{ name: "x", riskClass: "needsApproval", ...tool }],
      },
    ]);

  it("accepts a short form that keeps each argument", () => {
    expect(
      problemsOf({
        summary: "create {title} from {start} to {end}[ on {calendarId}]",
        shortSummary: "create {title} {range:start-end}[ on {calendarId}]",
      })
    ).toEqual([]);
  });

  it("refuses a short form that drops an argument", () => {
    expect(
      problemsOf({
        summary: "create {title} from {start} to {end}[ on {calendarId}]",
        shortSummary: "create {title} {time:start}",
      })
    ).toEqual([
      expect.stringContaining("leaves out the argument end"),
      expect.stringContaining("leaves out the argument calendarId"),
    ]);
  });

  it("refuses a short form that drops one path of a placeholder with options", () => {
    expect(
      problemsOf({
        summary: "invite {attendees.email|attendeeEmails}",
        shortSummary: "invite {attendeeEmails}",
      })
    ).toEqual([
      expect.stringContaining("leaves out the argument attendees.email"),
    ]);
  });

  it("refuses a short form that shows only one of two arguments in one placeholder", () => {
    expect(
      problemsOf({ summary: "make {a} and {b}", shortSummary: "make {a|b}" })
    ).toEqual([
      expect.stringContaining("leaves out the argument a"),
      expect.stringContaining("leaves out the argument b"),
    ]);
  });

  it("refuses a short form that puts another argument before the one that the long form shows", () => {
    expect(
      problemsOf({ summary: "make {a}", shortSummary: "make {b|a}" })
    ).toEqual([expect.stringContaining("leaves out the argument a")]);
  });

  it("refuses a short form that takes the options of a placeholder in another order", () => {
    expect(
      problemsOf({ summary: "make {a|b}", shortSummary: "make {b|a}" })
    ).toEqual([expect.stringContaining("leaves out the argument a|b")]);
  });

  it("refuses a short form that shows one argument for two placeholders", () => {
    expect(
      problemsOf({
        summary: "make {a} twice {a}",
        shortSummary: "make {a}",
      })
    ).toEqual([expect.stringContaining("leaves out the argument a")]);
  });

  it("refuses a display name that holds a colon and a space, which ends the Connection name in a line", () => {
    expect(
      mcpCatalogProblems([
        { ...entry, displayName: "Calendar: work", tools: [] },
      ])
    ).toEqual([expect.stringContaining("display name")]);
  });

  it("refuses a short form with no summary template", () => {
    expect(problemsOf({ shortSummary: "make {title}" })).toEqual([
      expect.stringContaining("which has no summary template"),
    ]);
  });

  it.each([
    "make [ {title}",
    "make {bad path}",
    "make {time:bad path}",
    "make {range:start}",
  ])("refuses the short form %s", (shortSummary) => {
    expect(problemsOf({ summary: "make {title}", shortSummary })).not.toEqual(
      []
    );
  });

  it("refuses a time mark in a summary template", () => {
    expect(
      problemsOf({ summary: "make {time:start}", shortSummary: "make {start}" })
    ).toEqual([expect.stringContaining("invalid placeholder {time:start}")]);
  });
});
