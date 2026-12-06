import { DateTime } from "effect";
import { describe, expect, it } from "vitest";

import { checkInTextOf } from "../../src/personal-agent/fired-check-in.ts";
import {
  checkInRhythmText,
  isDueOn,
  rhythmOfInput,
} from "../../src/routine/check-in-rhythm.ts";
import type { CheckInRhythm } from "../../src/routine/check-in-rhythm.ts";
import {
  consecutiveMisses,
  dayStateOf,
  startingOnFirstCheckIn,
} from "../../src/routine/routine-days.ts";
import type { RoutineManifest } from "../../src/routine/routine-manifest.ts";
import type { RoutineStateOn } from "../../src/routine/routine-state.ts";
import type { StoredRoutine } from "../../src/routine/routines.ts";
import { tomorrowAt } from "../../src/routine/snooze-check-in-tool.ts";

const monday = "2026-11-30";

const active: RoutineStateOn = { state: "active", heldUntil: undefined };

const heldToDecember1: RoutineStateOn = {
  state: "held",
  heldUntil: "2026-12-01",
};

const versionOf = (rhythm: CheckInRhythm, stateOn: RoutineStateOn) => ({
  fromPeriod: "2026-11-01",
  manifest: {
    trackerIds: ["tracker"],
    checkIn: {
      scheduleId: "schedule",
      time: "21:00",
      rhythm,
      onlyIfNotLogged: true,
      nudge: true,
    },
    stateOn,
  } satisfies RoutineManifest,
});

const daily = versionOf({ _tag: "Daily" }, active);

const today = "2026-12-06";

const dayOf = (state: "done" | "missing" | "paused") => ({
  period: monday,
  state,
});

const routineNamed = (name: string): StoredRoutine => ({
  routineId: name,
  name,
  version: 1,
  state: "active",
  heldUntil: undefined,
  trustLevel: "owner",
  changedAt: today,
  checkIn: daily.manifest.checkIn,
  target: undefined,
  coachingLevel: undefined,
  trackers: [],
});

describe("a Check-in rhythm", () => {
  it.each([
    { input: "daily", period: monday, due: true },
    { input: "weekdays", period: monday, due: true },
    { input: "weekdays", period: "2026-12-05", due: false },
    { input: { weekdays: ["Saturday"] }, period: "2026-12-05", due: true },
    { input: { weekdays: ["Saturday"] }, period: monday, due: false },
    { input: { everyDays: 3 }, period: monday, due: true },
    { input: { everyDays: 3 }, period: "2026-12-01", due: false },
    { input: { everyDays: 3 }, period: "2026-12-03", due: true },
    { input: { everyDays: 3 }, period: "2026-11-27", due: false },
  ] as const)("$input is due on $period: $due", ({ input, period, due }) => {
    expect(isDueOn(rhythmOfInput(input, monday), period)).toBe(due);
  });

  it.each([
    { input: "daily", text: "daily at 21:00" },
    { input: "weekdays", text: "weekdays at 21:00" },
    { input: { weekdays: ["Friday", "Monday"] }, text: "Mon, Fri at 21:00" },
    { input: { everyDays: 2 }, text: "every 2 days at 21:00" },
  ] as const)("$input reads as $text", ({ input, text }) => {
    expect(checkInRhythmText(rhythmOfInput(input, monday), "21:00")).toBe(text);
  });
});

describe("the state of a day", () => {
  it.each([
    { when: "a done entry", done: [true], state: "done" },
    { when: "only skipped entries", done: [false], state: "skipped" },
    { when: "a skipped and a done entry", done: [false, true], state: "done" },
    { when: "no entry on a due day", done: [], state: "missing" },
  ] as const)("is $state for $when", ({ done, state }) => {
    expect(dayStateOf({ period: monday, version: daily, done, today })).toBe(
      state
    );
  });

  it("is paused for a held day, and missing after the hold", () => {
    const held = versionOf({ _tag: "Daily" }, heldToDecember1);
    expect(dayStateOf({ period: monday, version: held, done: [], today })).toBe(
      "paused"
    );
    expect(
      dayStateOf({ period: "2026-12-02", version: held, done: [], today })
    ).toBe("missing");
  });

  it("has no state before the Routine, on a day the rhythm skips, or today", () => {
    expect(
      dayStateOf({ period: monday, version: undefined, done: [], today })
    ).toBeUndefined();
    expect(
      dayStateOf({
        period: "2026-12-05",
        version: versionOf({ _tag: "Weekdays", weekdays: ["Monday"] }, active),
        done: [],
        today,
      })
    ).toBeUndefined();
    expect(
      dayStateOf({ period: today, version: daily, done: [], today })
    ).toBeUndefined();
  });

  it("counts the missing days just before a period", () => {
    expect(
      consecutiveMisses([dayOf("done"), dayOf("missing"), dayOf("missing")])
    ).toBe(2);
    expect(
      consecutiveMisses([dayOf("missing"), dayOf("paused"), dayOf("missing")])
    ).toBe(1);
    expect(consecutiveMisses([])).toBe(0);
  });
});

describe("the text of Check-ins due together", () => {
  it("names each Routine and its day in one message", () => {
    expect(
      checkInTextOf([
        {
          scheduleId: "a",
          routine: routineNamed("Read"),
          period: "2026-12-06",
          nudge: false,
        },
        {
          scheduleId: "b",
          routine: routineNamed("Run"),
          period: "2026-12-06",
          nudge: true,
        },
      ])
    ).toBe(
      "Check-ins:\n- Read, Sun 6 Dec\n- Run, Sun 6 Dec. The last 2 check-ins had no answer, and that is fine.\nDid you do them?"
    );
  });
});

describe("the Tomorrow snooze", () => {
  const warsaw = DateTime.zoneMakeNamedUnsafe("Europe/Warsaw");

  it.each([
    {
      when: "in the evening",
      now: "2026-12-06T20:30:00Z",
      due: "2026-12-07T20:00:00.000Z",
    },
    {
      when: "at 00:30, before 04:00, still the day before",
      now: "2026-12-06T23:30:00Z",
      due: "2026-12-07T20:00:00.000Z",
    },
    {
      when: "at 05:00",
      now: "2026-12-07T04:00:00Z",
      due: "2026-12-08T20:00:00.000Z",
    },
  ])("asks again on the next day $when", ({ now, due }) => {
    expect(
      DateTime.formatIso(tomorrowAt("21:00", DateTime.makeUnsafe(now), warsaw))
    ).toBe(due);
  });
});

describe("the first day of each version", () => {
  it("is never before the first Check-in day of the Routine", () => {
    const versions = [
      { ...daily, fromPeriod: "2026-12-07" },
      { ...daily, fromPeriod: "2026-12-06" },
      { ...daily, fromPeriod: "2026-12-09" },
    ];
    expect(
      startingOnFirstCheckIn(versions).map(({ fromPeriod }) => fromPeriod)
    ).toEqual(["2026-12-07", "2026-12-07", "2026-12-09"]);
  });
});
