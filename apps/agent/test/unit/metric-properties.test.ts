import { DateTime } from "effect";
import { describe, expect, it } from "vitest";

import type { MetricOutcome } from "../../src/routine/metric-answer.ts";
import type { MetricRow } from "../../src/routine/metric-columns.ts";
import { runMetric } from "../../src/routine/metric-engine.ts";
import { periodGroups } from "../../src/routine/metric.ts";
import type { Metric } from "../../src/routine/metric.ts";
import {
  addDays,
  daysFromTo,
  loggedPeriodOf,
  weekdayIndexOf,
} from "../../src/routine/routine-period.ts";
import type { TrackerField } from "../../src/routine/tracker-fields.ts";

const runs = 200;

const warsaw = DateTime.zoneMakeNamedUnsafe("Europe/Warsaw");

const fields: readonly TrackerField[] = [
  { key: "done", type: "done" },
  { key: "minutes", type: "duration" },
];

const springForward = "2026-03-29";

const fallBack = "2026-10-25";

const modulus = 2_147_483_648;

const randomOf = (seed: number) => {
  let state = seed % modulus;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % modulus;
    return state / modulus;
  };
};

const integerOf = (random: () => number, below: number) =>
  Math.floor(random() * below);

const rowOf = (period: string, done: boolean): MetricRow => ({
  period,
  createdAt: `${period}T12:00:00Z`,
  values: { done, minutes: { amount: 10, unit: "min" } },
});

const answered = (outcome: MetricOutcome) => {
  if (outcome._tag !== "Answered") {
    throw new Error(`Expected an answer, got ${JSON.stringify(outcome)}`);
  }
  return outcome.answer.result;
};

const run = (metric: Metric, rows: readonly MetricRow[], today: string) =>
  answered(runMetric({ metric, fields, rows, today }));

const naiveStreak = (done: ReadonlySet<string>, today: string) => {
  let day = done.has(today) ? today : addDays(today, -1);
  let streak = 0;
  for (; done.has(day); day = addDays(day, -1)) {
    streak += 1;
  }
  return streak;
};

const windowAround = (random: () => number, anchor: string) => {
  const from = addDays(anchor, -integerOf(random, 20));
  const to = addDays(anchor, integerOf(random, 20));
  return { from, to };
};

const daysFrom = (from: string, to: string) =>
  Array.from({ length: daysFromTo(from, to) }, (_, index) =>
    addDays(from, index)
  );

describe("streak properties", () => {
  it.each([springForward, fallBack])(
    "equals the run of done days that ends today or yesterday, around %s",
    (anchor) => {
      const random = randomOf(anchor.length * 7919);
      for (let index = 0; index < runs; index += 1) {
        const { from, to } = windowAround(random, anchor);
        const rows = daysFrom(from, to).flatMap((day) =>
          random() < 0.8 ? [rowOf(day, random() < 0.85)] : []
        );
        const done = new Set(
          rows
            .filter(({ values }) => values["done"] === true)
            .map(({ period }) => period)
        );
        expect(run({ aggregate: "streak" }, rows, to)).toMatchObject({
          value: naiveStreak(done, to),
        });
      }
    }
  );

  it.each([springForward, fallBack])(
    "counts one day for each local day when the Owner logs daily across %s",
    (anchor) => {
      const random = randomOf(anchor.length * 104_729);
      for (let index = 0; index < runs; index += 1) {
        const { from, to } = windowAround(random, anchor);
        const days = daysFrom(from, to);
        const rows = days.map((day) => {
          const hour = 4 + integerOf(random, 20);
          const minute = integerOf(random, 60);
          const local = DateTime.makeZonedUnsafe(
            `${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`,
            { timeZone: warsaw, adjustForTimeZone: true }
          );
          return rowOf(loggedPeriodOf(DateTime.toUtc(local), warsaw), true);
        });
        expect(rows.map(({ period }) => period)).toStrictEqual(days);
        expect(run({ aggregate: "streak" }, rows, to)).toMatchObject({
          value: days.length,
        });
      }
    }
  );
});

const groupsOf = (result: ReturnType<typeof run>) => {
  if (!("groups" in result)) {
    throw new Error("Expected groups");
  }
  return result.groups;
};

describe("period group properties", () => {
  it.each(
    periodGroups.flatMap((period) =>
      [springForward, fallBack].map((anchor) => ({ period, anchor }))
    )
  )(
    "$period groups around $anchor split the rows and the days once",
    ({ period, anchor }) => {
      const random = randomOf(period.length * 31 + anchor.length);
      for (let index = 0; index < runs; index += 1) {
        const { from, to } = windowAround(random, anchor);
        const rows = daysFrom(from, to).flatMap((day) =>
          random() < 0.6 ? [rowOf(day, random() < 0.5)] : []
        );
        const counted = groupsOf(
          run({ aggregate: "count", from, to, groupBy: { period } }, rows, to)
        );
        expect(
          counted.reduce((total, { rows: inGroup }) => total + inGroup, 0)
        ).toBe(rows.length);
        const rated = groupsOf(
          run(
            { aggregate: "done_rate", from, to, groupBy: { period } },
            rows,
            to
          )
        );
        expect(rated.reduce((total, { days = 0 }) => total + days, 0)).toBe(
          daysFromTo(from, to)
        );
        expect(
          rated.reduce((total, { doneDays = 0 }) => total + doneDays, 0)
        ).toBe(rows.filter(({ values }) => values["done"] === true).length);
      }
    }
  );

  it("starts each week on a Monday and holds at most 7 days", () => {
    const random = randomOf(42);
    for (let index = 0; index < runs; index += 1) {
      const { from, to } = windowAround(random, fallBack);
      const rated = groupsOf(
        run(
          { aggregate: "done_rate", from, to, groupBy: { period: "week" } },
          [],
          to
        )
      );
      for (const { group, days = 0 } of rated) {
        expect(weekdayIndexOf(group.replace("week of ", ""))).toBe(1);
        expect(days).toBeLessThanOrEqual(7);
      }
    }
  });
});
