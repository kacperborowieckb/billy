import { DateTime } from "effect";
import { describe, expect, it } from "vitest";

import type { GoalPlan } from "../src/goal-plan/goal-plan.ts";
import { calendarEventsOfText } from "../src/quiet-look/calendar-events.ts";
import { lookNewsOf } from "../src/quiet-look/look-news.ts";
import { quietLookTimes } from "../src/quiet-look/quiet-look-schedule.ts";

const timesOf = (start: string, end: string) =>
  quietLookTimes({ start, end }).map(({ time }) => time);

describe("the times of the Quiet Looks", () => {
  it("are spread over the hours in which the Owner is awake", () => {
    expect(timesOf("22:00", "08:00")).toEqual(["10:20", "15:00", "19:40"]);
  });

  it("follow Quiet Hours that start after midnight", () => {
    expect(timesOf("02:00", "10:00")).toEqual(["12:40", "18:00", "23:20"]);
  });
});

const occurrence = (id: string, date: string) => ({
  id,
  recurringEventId: "birthday",
  summary: "Ana's birthday",
  start: { date },
});

describe("a repeating event of the calendar", () => {
  const now = DateTime.makeUnsafe("2026-12-16T10:00:00Z");
  const timeZone = DateTime.zoneMakeNamedUnsafe("Europe/Warsaw");
  const events = calendarEventsOfText(
    JSON.stringify({
      events: [occurrence("b1", "2026-12-18"), occurrence("b2", "2026-12-19")],
    }),
    timeZone
  );
  const plan: GoalPlan = {
    goalPlanId: "plan",
    goal: "be a better friend",
    why: "",
    doneWhen: "",
    nextStep: "",
    billyCan: "",
    state: "active",
    version: 1,
    waitsForFirstBrief: false,
    notesTrustLevel: "owner",
    profileEntryIds: [],
    routineIds: [],
    createdAt: "2026-12-01T10:00:00Z",
    changedAt: "2026-12-01T10:00:00Z",
  };
  const eventNewsSeen = (seenAt: string) =>
    lookNewsOf({
      plans: [plan],
      helps: [],
      openLoops: [],
      jobsByGoal: new Map(),
      runs: [],
      events,
      seen: new Map([
        [
          "event:birthday",
          { subject: "event:birthday", state: "repeats", seenAt },
        ],
      ]),
      now,
      timeZone,
      webSearchIsOn: true,
    }).filter(({ about }) => about === "event");

  it("is one entry, new each year and not each week", () => {
    expect(events).toHaveLength(1);
    expect(eventNewsSeen("2026-12-09T10:00:00Z")).toHaveLength(0);
    expect(eventNewsSeen("2025-12-16T10:00:00Z")).toHaveLength(1);
  });
});
