import { DateTime } from "effect";
import { describe, expect, it } from "vitest";

import { mcpCatalogEntryOf } from "../../src/mcp/mcp-catalog.ts";
import { mcpEarlierStateKeyOf } from "../../src/mcp/mcp-earlier-read.ts";
import { mcpCallLabelOf } from "../../src/mcp/mcp-spoken-change.ts";
import googleCalendar from "../../src/mcp/profiles/google_calendar.json" with { type: "json" };
import {
  clockNamesOf,
  failedSentenceOf,
  namesChange,
} from "../../src/receipt/spoken-change.ts";
import { dayNamesOf } from "../../src/time/local-time.ts";

const calendar = mcpCatalogEntryOf(googleCalendar);

const moveOfEvent = {
  connection: calendar.catalogId,
  tool: "update_event",
  arguments: { eventId: "event-1", startTime: "2026-12-24T10:00:00" },
};

const failedSentenceOfMove = (
  earlierStates: Parameters<typeof mcpCallLabelOf>[0]["earlierStates"]
) => {
  const { spoken } = mcpCallLabelOf(
    { catalog: [calendar], ...(earlierStates ? { earlierStates } : {}) },
    moveOfEvent
  );
  return spoken?.notRun === undefined
    ? undefined
    : failedSentenceOf(spoken.notRun);
};

describe("the check that a text names a change", () => {
  it.each([
    { text: "I will check at 9:00.", isNamed: true },
    { text: "I will check at 09:00.", isNamed: true },
    { text: "I will check at 9 am.", isNamed: true },
    { text: "I will check at 9:00 a.m.", isNamed: true },
    { text: "I will check at 9:00 pm.", isNamed: false },
    { text: "I will check at 9 p.m.", isNamed: false },
    { text: "I will check at 21:00.", isNamed: false },
    { text: "I will check at 9.", isNamed: false },
  ])("gives $isNamed for 09:00 in $text", ({ text, isNamed }) => {
    expect(namesChange(text, clockNamesOf("Thu 09:00"))).toBe(isNamed);
  });

  it("reads noon and midnight on the 12-hour clock", () => {
    expect(namesChange("at 12 pm", clockNamesOf("12:00"))).toBe(true);
    expect(namesChange("at 12:30 am", clockNamesOf("00:30"))).toBe(true);
  });
});

describe("the check that a text names the moment of a Reminder", () => {
  const warsaw = DateTime.zoneMakeNamedUnsafe("Europe/Warsaw");
  const moment = {
    days: dayNamesOf(
      DateTime.makeUnsafe("2027-06-13T16:00:00Z"),
      DateTime.makeUnsafe("2027-06-11T22:30:00Z"),
      warsaw
    ),
    clocks: clockNamesOf("Sun 18:00"),
  };

  it.each([
    { text: "set, you'll get it Sunday 13 June at 18:00", isNamed: true },
    { text: "Ok. June 13, 6 p.m. it is", isNamed: true },
    { text: "I'll remind you tomorrow at 6 pm", isNamed: true },
    { text: "I'll remind you on 2027-06-13 at 18:00", isNamed: true },
    { text: "I'll remind you at 6 p.m. on Sunday", isNamed: true },
    { text: "I'll remind you at 6 p.m. Sunday.", isNamed: true },
    { text: "The clinic closes at 18:00.", isNamed: false },
    { text: "It closes at 6 pm. See you Sunday.", isNamed: false },
    { text: "It closes at 6 p.m. See you Sunday.", isNamed: false },
    { text: "See you Sunday. The clinic closes at 18:00.", isNamed: false },
    { text: "See you Sunday\nThe clinic closes at 18:00", isNamed: false },
    { text: "I'll remind you today at 18:00", isNamed: false },
    { text: "I'll remind you Monday at 18:00", isNamed: false },
  ])("gives $isNamed for $text", ({ text, isNamed }) => {
    expect(namesChange(text, [moment])).toBe(isNamed);
  });
});

describe("the sentence about a service change that did not run", () => {
  it("names the record when code read it before the call", () => {
    expect(
      failedSentenceOfMove(
        new Map([
          [
            mcpEarlierStateKeyOf(moveOfEvent),
            { values: { summary: "Dentist" }, parent: undefined },
          ],
        ])
      )
    ).toBe('I could not change "Dentist" in Google Calendar.');
  });

  it("names only the service when code did not read the record", () => {
    expect(failedSentenceOfMove(undefined)).toBe(
      "I could not make the change in Google Calendar."
    );
  });
});
