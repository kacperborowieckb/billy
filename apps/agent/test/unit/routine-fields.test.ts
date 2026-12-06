import { DateTime, Result } from "effect";
import { describe, expect, it } from "vitest";

import { changedFieldsOf } from "../../src/routine/routine-change.ts";
import { loggedPeriodOf } from "../../src/routine/routine-period.ts";
import { isPausedOn } from "../../src/routine/routine-state.ts";
import {
  checkedValuesOf,
  shownValuesOf,
  yesOrNoHabitFields,
} from "../../src/routine/tracker-fields.ts";
import type { TrackerField } from "../../src/routine/tracker-fields.ts";
import { convertedAmount } from "../../src/routine/units.ts";

const warsaw = DateTime.zoneMakeNamedUnsafe("Europe/Warsaw");

const runFields: readonly TrackerField[] = [
  ...yesOrNoHabitFields,
  { key: "distance", type: "number", unit: "km" },
  { key: "minutes", type: "duration" },
  { key: "felt", type: "scale", optional: true },
  { key: "kind", type: "choice", options: ["Easy", "Tempo"], optional: true },
];

describe("the values of a log", () => {
  it("parses each field type and fills done for a log", () => {
    expect(
      checkedValuesOf(runFields, {
        distance: "5.5 km",
        minutes: 30,
        felt: 4,
        kind: "tempo",
      })
    ).toEqual(
      Result.succeed({
        done: true,
        distance: { amount: 5.5, unit: "km" },
        minutes: { amount: 30, unit: "min" },
        felt: 4,
        kind: "Tempo",
      })
    );
  });

  it.each([
    { values: { minutes: 30 }, problem: "distance is missing" },
    { values: { distance: "5 kg", minutes: 30 }, problem: "does not convert" },
    { values: { distance: 5, minutes: 30, felt: 6 }, problem: "from 1 to 5" },
    {
      values: { distance: 5, minutes: 30, pace: 5 },
      problem: "pace is not a field",
    },
    {
      values: { distance: 5, minutes: 30, kind: "Long" },
      problem: "one of: Easy, Tempo",
    },
  ])("refuses $values with a reason", ({ values, problem }) => {
    const checked = checkedValuesOf(runFields, values);
    expect(Result.isFailure(checked)).toBe(true);
    expect(Result.isFailure(checked) && checked.failure.join("; ")).toContain(
      problem
    );
  });
});

describe("a unit change", () => {
  it("converts stored amounts when read and never changes them", () => {
    const changed = changedFieldsOf(runFields, {
      units: [{ key: "distance", unit: "mi" }],
    });
    const fields = Result.getOrThrow(changed);
    expect(
      shownValuesOf(fields, { done: true, distance: { amount: 5, unit: "km" } })
    ).toEqual({ done: true, distance: "3.11 mi" });
  });

  it.each([
    { from: "km", to: "mi", amount: 10, expected: 6.21371192237334 },
    { from: "h", to: "min", amount: 1.5, expected: 90 },
    { from: "lb", to: "kg", amount: 100, expected: 45.359237 },
  ])("converts $from to $to", ({ from, to, amount, expected }) => {
    expect(convertedAmount(amount, from, to)).toEqual(
      expect.objectContaining({ value: expect.closeTo(expected, 9) })
    );
  });

  it("refuses a unit of another dimension", () => {
    expect(
      Result.isFailure(
        changedFieldsOf(runFields, { units: [{ key: "distance", unit: "kg" }] })
      )
    ).toBe(true);
  });
});

describe("a field change", () => {
  it("adds an optional field and renames a label, keeping the keys", () => {
    expect(
      changedFieldsOf(yesOrNoHabitFields, {
        addFields: [{ key: "felt", type: "scale" }],
        renameFields: [{ key: "done", label: "Read" }],
      })
    ).toEqual(
      Result.succeed([
        { key: "done", type: "done", label: "Read" },
        { key: "felt", type: "scale", optional: true },
      ])
    );
  });

  it("refuses a key that exists and a number with no unit", () => {
    const changed = changedFieldsOf(runFields, {
      addFields: [
        { key: "felt", type: "scale" },
        { key: "weight", type: "number" },
      ],
    });
    expect(Result.isFailure(changed) && changed.failure).toEqual([
      "felt is already a field",
      "weight needs a unit",
    ]);
  });
});

describe("the period of a log in words with no date", () => {
  it.each([
    { at: "2026-12-06T00:30:00Z", period: "2026-12-05", when: "01:30 local" },
    { at: "2026-12-06T02:59:00Z", period: "2026-12-05", when: "03:59 local" },
    { at: "2026-12-06T03:00:00Z", period: "2026-12-06", when: "04:00 local" },
    {
      at: "2026-03-29T01:30:00Z",
      period: "2026-03-28",
      when: "03:30 local on the day the clocks go forward",
    },
    {
      at: "2026-03-29T02:00:00Z",
      period: "2026-03-29",
      when: "04:00 local on the day the clocks go forward",
    },
    {
      at: "2026-10-25T02:30:00Z",
      period: "2026-10-24",
      when: "03:30 local on the day the clocks go back",
    },
    {
      at: "2026-10-25T03:00:00Z",
      period: "2026-10-25",
      when: "04:00 local on the day the clocks go back",
    },
  ])("counts $when for $period", ({ at, period }) => {
    expect(loggedPeriodOf(DateTime.makeUnsafe(at), warsaw)).toBe(period);
  });
});

describe("a paused or held Routine", () => {
  it.each([
    {
      state: "active",
      heldUntil: undefined,
      period: "2026-12-06",
      paused: false,
    },
    {
      state: "paused",
      heldUntil: undefined,
      period: "2026-12-06",
      paused: true,
    },
    {
      state: "held",
      heldUntil: "2026-12-06",
      period: "2026-12-06",
      paused: true,
    },
    {
      state: "held",
      heldUntil: "2026-12-06",
      period: "2026-12-07",
      paused: false,
    },
  ] as const)(
    "is paused on $period: $paused ($state)",
    ({ state, heldUntil, period, paused }) => {
      expect(isPausedOn({ state, heldUntil }, period)).toBe(paused);
    }
  );
});
