import { DateTime, Option } from "effect";
import { describe, expect, it } from "vitest";

import {
  argumentsOnDay,
  hasUnknownRelativeDate,
} from "../../src/billy-page/relative-dates.ts";

const daysIn = (zoneName: string, today: string) => ({
  today,
  timeZone: Option.getOrThrow(DateTime.zoneMakeNamed(zoneName)),
});

const textOn = (text: string, zoneName: string, today: string) =>
  argumentsOnDay({ text }, daysIn(zoneName, today))["text"];

describe("relative dates of a frozen read", () => {
  it.each([
    ["{{today}}", "2026-12-24", "2026-12-24"],
    ["{{ today - 3 days | date }}", "2026-12-24", "2026-12-21"],
    ["{{week}}", "2026-12-27", "2026-12-21"],
    ["{{week}}", "2026-12-28", "2026-12-28"],
    ["{{week + 1 week}}", "2026-12-28", "2027-01-04"],
    ["{{month}}", "2027-01-31", "2027-01-01"],
    ["{{month + 1 month}}", "2027-01-31", "2027-02-01"],
    ["{{today + 1 month}}", "2027-01-31", "2027-02-28"],
    [
      "after:{{week}} before:{{week + 1 week}}",
      "2026-12-24",
      "after:2026-12-21 before:2026-12-28",
    ],
  ])("writes %s on %s as %s", (text, today, expected) => {
    expect(textOn(text, "Europe/Warsaw", today)).toBe(expected);
  });

  it.each([
    ["Europe/Warsaw", "2027-03-28", "2027-03-28T00:00:00.000+01:00"],
    ["Europe/Warsaw", "2027-03-29", "2027-03-29T00:00:00.000+02:00"],
    ["America/New_York", "2026-11-01", "2026-11-01T00:00:00.000-04:00"],
    ["America/New_York", "2026-11-02", "2026-11-02T00:00:00.000-05:00"],
  ])("gives the local midnight in %s on %s", (zone, today, expected) => {
    expect(textOn("{{today | instant}}", zone, today)).toBe(expected);
    expect(textOn("{{today | epoch}}", zone, today)).toBe(
      String(Date.parse(expected) / 1000)
    );
  });

  it("changes only the dates, at each depth of the arguments", () => {
    const args = {
      limit: 5,
      all: true,
      none: null,
      filter: { days: ["{{today}}", "Ana"], query: "from:ana" },
    };

    expect(argumentsOnDay(args, daysIn("Europe/Warsaw", "2026-12-24"))).toEqual(
      {
        ...args,
        filter: { days: ["2026-12-24", "Ana"], query: "from:ana" },
      }
    );
  });

  it.each([
    ["{{next week}}", true],
    ["{{week + one week}}", true],
    ["{{today | iso}}", true],
    ["{{today}} {{tomorrow}}", true],
    ["{{today + 1 day}}", false],
    ["meeting with Ana", false],
  ])("finds in %s a date that it does not know: %s", (text, unknown) => {
    expect(hasUnknownRelativeDate({ nested: [{ text }] })).toBe(unknown);
  });
});
