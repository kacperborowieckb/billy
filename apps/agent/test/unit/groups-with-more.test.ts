import { describe, expect, it } from "vitest";

import { withMoreInEachGroup } from "../../src/billy-page/groups-with-more.ts";
import type { MetricAnswer } from "../../src/routine/metric-answer.ts";

const answerOf = (values: Readonly<Record<string, number>>): MetricAnswer => ({
  aggregate: "max",
  includesDrafts: false,
  from: null,
  to: "2027-03-24",
  result: {
    groups: Object.entries(values).map(([group, value]) => ({
      group,
      value,
      rows: 1,
    })),
  },
});

describe("more values for each group of a query", () => {
  it("stand in the item of their group, and a value that is not there is null", () => {
    const { result } = withMoreInEachGroup(
      answerOf({ "Bench press": 82, Squat: 105 }),
      { field: "exercise" },
      [{ key: "reps", answer: answerOf({ "Bench press": 8, Deadlift: 5 }) }]
    );

    expect(result.groups).toEqual([
      { group: "Bench press", value: 82, rows: 1, reps: 8 },
      { group: "Deadlift", value: null, rows: 0, reps: 5 },
      { group: "Squat", value: 105, rows: 1, reps: null },
    ]);
  });

  it.each([
    {
      groupBy: { period: "weekday" as const },
      first: { Mon: 1, Sun: 2 },
      other: { Wed: 3 },
      order: ["Mon", "Wed", "Sun"],
    },
    {
      groupBy: { field: "effort" },
      first: { "2": 1, "10": 2 },
      other: { "3": 3 },
      order: ["2", "3", "10"],
    },
  ])("keep the order of $order", ({ groupBy, first, other, order }) => {
    const { result } = withMoreInEachGroup(answerOf(first), groupBy, [
      { key: "more", answer: answerOf(other) },
    ]);

    expect(result.groups.map(({ group }) => group)).toEqual(order);
  });
});
