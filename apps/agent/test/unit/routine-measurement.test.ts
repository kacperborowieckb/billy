import { DateTime } from "effect";
import { describe, expect, it } from "vitest";

import { loggedLineOf } from "../../src/personal-agent/check-in-reply.ts";
import {
  checkInPeriodOf,
  weekStartOf,
} from "../../src/routine/routine-period.ts";
import {
  doneCountOf,
  periodsSoFarInWeek,
  streakOf,
} from "../../src/routine/routine-query.ts";

const warsaw = DateTime.zoneMakeNamedUnsafe("Europe/Warsaw");

const utc = (iso: string) => DateTime.makeUnsafe(iso);

describe("the period of a Check-in", () => {
  it.each([
    {
      when: "is held to 08:00 after a Check-in at 23:00",
      dueAt: "2026-12-06T07:00:00Z",
      checkInTime: "23:00",
      period: "2026-12-05",
    },
    {
      when: "fires at 01:30 after a Check-in at 22:30 the day before",
      dueAt: "2026-12-06T00:30:00Z",
      checkInTime: "22:30",
      period: "2026-12-05",
    },
    {
      when: "fires on the day the clocks go forward",
      dueAt: "2026-03-29T01:00:00Z",
      checkInTime: "02:30",
      period: "2026-03-29",
    },
  ])(
    "is the local day of the Check-in when it $when",
    ({ dueAt, checkInTime, period }) => {
      expect(checkInPeriodOf(utc(dueAt), checkInTime, warsaw)).toBe(period);
    }
  );
});

describe("the query engine", () => {
  const done = new Set([
    "2026-12-01",
    "2026-12-02",
    "2026-12-04",
    "2026-12-05",
  ]);

  it("counts the streak of done days that ends at a period", () => {
    expect(streakOf(done, "2026-12-05")).toBe(2);
    expect(streakOf(done, "2026-12-02")).toBe(2);
    expect(streakOf(done, "2026-12-03")).toBe(0);
  });

  it("counts the done days of a range, both ends included", () => {
    expect(doneCountOf(done, "2026-11-30", "2026-12-04")).toBe(3);
    expect(doneCountOf(done, "2026-12-06", "2026-12-07")).toBe(0);
  });

  it("starts the week on Monday and counts its days so far", () => {
    expect(weekStartOf("2026-12-06")).toBe("2026-11-30");
    expect(weekStartOf("2026-11-30")).toBe("2026-11-30");
    expect(periodsSoFarInWeek("2026-11-30")).toBe(1);
    expect(periodsSoFarInWeek("2026-12-06")).toBe(7);
  });
});

describe("the code line after a Check-in tap", () => {
  const answer = { routineName: "Reading", period: "2026-12-05" };

  it("names no streak after Skip", () => {
    expect(
      loggedLineOf(answer, false, {
        streak: 0,
        doneThisWeek: 3,
        daysThisWeek: 6,
      })
    ).toBe("Skipped: Reading, Sat 5 Dec. 3 of 6 this week.");
  });
});
