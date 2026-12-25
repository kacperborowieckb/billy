import { Option, Result } from "effect";
import { describe, expect, it } from "vitest";

import {
  estimatedOneRepMax,
  evaluate,
  parseExpression,
} from "../../src/routine/derived-expression.ts";
import { numberOfEntry } from "../../src/routine/entry-cells.ts";
import type { MetricOutcome } from "../../src/routine/metric-answer.ts";
import type { MetricRow } from "../../src/routine/metric-columns.ts";
import { runMetric } from "../../src/routine/metric-engine.ts";
import type { MetricInput } from "../../src/routine/metric-engine.ts";
import type { RoutineDays } from "../../src/routine/metric-groups.ts";
import type { Metric } from "../../src/routine/metric.ts";
import type {
  EntryValues,
  TrackerField,
} from "../../src/routine/tracker-fields.ts";
import {
  workoutDerivedValuesOf,
  workoutSetFieldsOf,
} from "../../src/routine/workout-set.ts";

const today = "2026-12-06";

const gymFields: readonly TrackerField[] = [
  { key: "done", type: "done" },
  ...workoutSetFieldsOf("kg"),
];

const sleepFields: readonly TrackerField[] = [
  { key: "done", type: "done" },
  { key: "hours", type: "duration", unit: "h" },
  { key: "mood", type: "choice", options: ["good", "bad"] },
  { key: "bedtime", type: "time", optional: true },
];

let sequence = 0;

const row = (period: string, values: EntryValues): MetricRow => {
  sequence += 1;
  return {
    period,
    createdAt: `${period}T20:00:${String(sequence % 60).padStart(2, "0")}Z`,
    values,
  };
};

const set = (period: string, exercise: string, setText: string) => {
  const [weight = "", reps = "", sets] = setText.split("x");
  const [amount = "", unit = "kg"] = weight.split(" ");
  return row(period, {
    done: true,
    exercise,
    weight: { amount: Number(amount), unit },
    reps: Number(reps),
    ...(sets === undefined ? {} : { sets: Number(sets) }),
  });
};

const gymRows = [
  set("2026-01-10", "Bench", "70x5x3"),
  set("2026-03-02", "bench", "80x5x3"),
  set("2026-03-02", "Squat", "100x5x5"),
  set("2026-06-15", "bench", "187 lbx3"),
  set("2026-11-30", "deadlift", "140x2x1"),
  set("2025-12-20", "bench", "90x1x1"),
];

const sleep = (period: string, hours: number, mood: string) =>
  row(period, { done: true, hours: { amount: hours, unit: "h" }, mood });

const sleepRows = [
  sleep("2026-11-30", 7, "good"),
  sleep("2026-12-01", 6.5, "bad"),
  sleep("2026-12-02", 7.5, "good"),
  sleep("2026-12-03", 6, "bad"),
  sleep("2026-12-04", 7, "good"),
  row("2026-12-05", {
    done: true,
    hours: { amount: 540, unit: "min" },
    mood: "good",
    bedtime: "23:30",
  }),
  sleep("2026-12-06", 8, "good"),
];

const run = (
  metric: Metric,
  input: Partial<Omit<MetricInput, "metric">> = {}
): MetricOutcome =>
  runMetric({ metric, fields: gymFields, rows: gymRows, today, ...input });

const answerOf = (outcome: MetricOutcome) => {
  if (outcome._tag !== "Answered") {
    throw new Error(`Expected an answer, got ${JSON.stringify(outcome)}`);
  }
  return outcome.answer;
};

const resultOf = (outcome: MetricOutcome) => answerOf(outcome).result;

const valueOf = (outcome: MetricOutcome) => {
  const result = resultOf(outcome);
  if (!("value" in result)) {
    throw new Error("Expected one value");
  }
  return result.value;
};

const groupsOf = (outcome: MetricOutcome) => {
  const result = resultOf(outcome);
  if (!("groups" in result)) {
    throw new Error("Expected groups");
  }
  return result.groups.map(({ group, value }) => [group, value]);
};

const onSleep = { fields: sleepFields, rows: sleepRows };

const read = (period: string, minutes: number) =>
  row(period, { done: true, minutes: { amount: minutes, unit: "min" } });

const many = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    row(`2026-01-${String((index % 28) + 1).padStart(2, "0")}`, {
      done: true,
    })
  );

const doneRateByDay = (from: string, to: string) =>
  run(
    { aggregate: "done_rate", from, to, groupBy: { period: "day" } },
    onSleep
  );

describe("derived expressions", () => {
  it.each([
    { text: "weight * reps * sets", value: 1200 },
    { text: "weight × reps ÷ 2", value: 200 },
    { text: "(weight + 20) * 2 - reps", value: 195 },
    { text: "-reps + 10", value: 5 },
    { text: "e1rm(weight, reps)", value: estimatedOneRepMax(80, 5) },
  ])("$text gives $value", ({ text, value }) => {
    const expression = Result.getOrThrow(parseExpression(text));
    const numbers: Record<string, number> = { weight: 80, reps: 5, sets: 3 };
    expect(
      evaluate(expression, (key) => Option.fromNullishOr(numbers[key]))
    ).toStrictEqual(Option.some(value));
  });

  it.each([
    "weight *",
    "weight ^ 2",
    "sqrt(weight)",
    "(weight",
    "weight reps",
    "x".repeat(201),
  ])("refuses %s", (text) => {
    expect(Result.isFailure(parseExpression(text))).toBe(true);
  });

  it("gives no value for a division by zero", () => {
    const expression = Result.getOrThrow(parseExpression("weight / 0"));
    expect(Option.isNone(evaluate(expression, () => Option.some(5)))).toBe(
      true
    );
  });
});

describe("the workout set", () => {
  it("computes volume and estimated 1RM for 80x5x3", () => {
    const values: EntryValues = {
      exercise: "bench",
      weight: { amount: 80, unit: "kg" },
      reps: 5,
      sets: 3,
    };
    expect(
      workoutDerivedValuesOf(gymFields, numberOfEntry(gymFields, values))
    ).toStrictEqual({ volume: "1200 kg", e1rm: "93.33 kg" });
  });

  it("takes one set when sets is missing and the weight itself for 1 rep", () => {
    const values: EntryValues = {
      exercise: "bench",
      weight: { amount: 220, unit: "lb" },
      reps: 1,
    };
    expect(
      workoutDerivedValuesOf(gymFields, numberOfEntry(gymFields, values))
    ).toStrictEqual({ volume: "99.79 kg", e1rm: "99.79 kg" });
  });
});

describe("aggregates", () => {
  const benchThisYear = {
    from: "2026-01-01",
    where: [{ field: "exercise", op: "=", value: "bench" }],
  } as const;

  it("best gives the highest value and its day: best bench this year", () => {
    const outcome = run({
      aggregate: "best",
      field: "weight",
      ...benchThisYear,
    });
    expect(resultOf(outcome)).toStrictEqual({
      value: 84.82,
      period: "2026-06-15",
      rows: 3,
    });
    expect(answerOf(outcome).unit).toBe("kg");
  });

  it("best of the estimated 1RM", () => {
    expect(
      valueOf(run({ aggregate: "best", field: "e1rm", ...benchThisYear }))
    ).toBe(93.33);
  });

  it.each([
    { aggregate: "count", value: 3 },
    { aggregate: "sum", value: 234.82 },
    { aggregate: "average", value: 78.27 },
    { aggregate: "min", value: 70 },
    { aggregate: "max", value: 84.82 },
    { aggregate: "last", value: 84.82 },
    { aggregate: "distinct_count", value: 3 },
  ] as const)("$aggregate of the weight of bench", ({ aggregate, value }) => {
    expect(valueOf(run({ aggregate, field: "weight", ...benchThisYear }))).toBe(
      value
    );
  });

  it("sum of volume, a built-in derived field", () => {
    expect(
      valueOf(run({ aggregate: "sum", field: "volume", ...benchThisYear }))
    ).toBe(2504.47);
  });

  it("count with no field counts the entries", () => {
    expect(valueOf(run({ aggregate: "count" }))).toBe(gymRows.length);
  });

  it("distinct_count counts text case-blind", () => {
    expect(
      valueOf(run({ aggregate: "distinct_count", field: "exercise" }))
    ).toBe(3);
  });

  it("last gives a text and its day", () => {
    expect(
      resultOf(run({ aggregate: "last", field: "exercise" }))
    ).toStrictEqual({ value: "deadlift", period: "2026-11-30", rows: 6 });
  });

  it("streak counts done days up to today, or yesterday when today is open", () => {
    expect(valueOf(run({ aggregate: "streak" }, onSleep))).toBe(7);
    expect(
      valueOf(run({ aggregate: "streak", to: "2026-12-07" }, onSleep))
    ).toBe(7);
    expect(
      valueOf(run({ aggregate: "streak", from: "2026-12-04" }, onSleep))
    ).toBe(3);
  });

  it("done_rate divides done days by all days of the range", () => {
    expect(
      resultOf(
        run(
          { aggregate: "done_rate", from: "2026-11-24", to: "2026-12-07" },
          onSleep
        )
      )
    ).toStrictEqual({ value: 0.5, doneDays: 7, days: 14, rows: 7 });
  });

  it("sum, average, min, and max of an empty range", () => {
    const empty = { from: "2027-01-01", to: "2027-01-31" };
    expect(valueOf(run({ aggregate: "sum", field: "weight", ...empty }))).toBe(
      0
    );
    for (const aggregate of [
      "average",
      "min",
      "max",
      "best",
      "last",
    ] as const) {
      expect(valueOf(run({ aggregate, field: "weight", ...empty }))).toBeNull();
    }
  });

  it("converts amounts in other units into the current unit", () => {
    expect(valueOf(run({ aggregate: "max", field: "hours" }, onSleep))).toBe(9);
  });

  it("reads drafts only when the query asks, and says so", () => {
    expect(
      answerOf(run({ aggregate: "count", drafts: true })).includesDrafts
    ).toBe(true);
    expect(answerOf(run({ aggregate: "count" })).includesDrafts).toBe(false);
  });
});

describe("filters", () => {
  it.each([
    { op: "=", value: 7, count: 2 },
    { op: ">", value: 7, count: 3 },
    { op: ">", value: "420 min", count: 3 },
  ] as const)("hours $op $value", ({ op, value, count }) => {
    expect(
      valueOf(
        run(
          { aggregate: "count", where: [{ field: "hours", op, value }] },
          onSleep
        )
      )
    ).toBe(count);
  });

  it("compares a choice with = and != case-blind", () => {
    expect(
      valueOf(
        run(
          {
            aggregate: "count",
            where: [{ field: "mood", op: "!=", value: "GOOD" }],
          },
          onSleep
        )
      )
    ).toBe(2);
  });

  it("orders a time", () => {
    expect(
      valueOf(
        run(
          {
            aggregate: "count",
            where: [{ field: "bedtime", op: ">", value: "23:00" }],
          },
          onSleep
        )
      )
    ).toBe(1);
  });

  it("filters on done with true or false", () => {
    expect(
      valueOf(
        run(
          {
            aggregate: "count",
            where: [{ field: "done", op: "=", value: true }],
          },
          onSleep
        )
      )
    ).toBe(7);
  });

  it("filters on a derived field", () => {
    expect(
      valueOf(
        run({
          aggregate: "count",
          derived: [{ key: "load", expression: "weight * reps" }],
          where: [{ field: "load", op: ">=", value: 400 }],
        })
      )
    ).toBe(2);
  });

  it.each([
    {
      when: "a text is ordered",
      where: { field: "mood", op: ">", value: "good" },
    },
    {
      when: "a number gets a word",
      where: { field: "hours", op: "=", value: "many" },
    },
    {
      when: "an amount has a unit of another kind",
      where: { field: "hours", op: "=", value: "5 kg" },
    },
    {
      when: "done gets a text",
      where: { field: "done", op: "=", value: "yes" },
    },
    {
      when: "the field is unknown",
      where: { field: "steps", op: "=", value: 1 },
    },
  ] as const)("is invalid when $when", ({ where }) => {
    expect(run({ aggregate: "count", where: [where] }, onSleep)._tag).toBe(
      "Invalid"
    );
  });
});

describe("groups", () => {
  it("average sleep, weekdays against weekends", () => {
    expect(
      groupsOf(
        run(
          {
            aggregate: "average",
            field: "hours",
            groupBy: { period: "weekpart" },
          },
          onSleep
        )
      )
    ).toStrictEqual([
      ["weekday", 6.8],
      ["weekend", 8.5],
    ]);
  });

  it.each([
    {
      period: "day",
      groups: [
        ["2026-11-30", 1],
        ["2026-12-01", 1],
        ["2026-12-02", 1],
        ["2026-12-03", 1],
        ["2026-12-04", 1],
        ["2026-12-05", 1],
        ["2026-12-06", 1],
      ],
    },
    { period: "week", groups: [["week of 2026-11-30", 7]] },
    {
      period: "month",
      groups: [
        ["2026-11", 1],
        ["2026-12", 6],
      ],
    },
    {
      period: "weekday",
      groups: [
        ["Mon", 1],
        ["Tue", 1],
        ["Wed", 1],
        ["Thu", 1],
        ["Fri", 1],
        ["Sat", 1],
        ["Sun", 1],
      ],
    },
  ] as const)("groups by $period", ({ period, groups }) => {
    expect(
      groupsOf(run({ aggregate: "count", groupBy: { period } }, onSleep))
    ).toStrictEqual(groups);
  });

  it("groups by a field", () => {
    expect(
      groupsOf(
        run({ aggregate: "max", field: "e1rm", groupBy: { field: "exercise" } })
      )
    ).toStrictEqual([
      ["bench", 93.33],
      ["deadlift", 149.33],
      ["squat", 116.67],
    ]);
  });

  it.each([
    { aggregate: "max" as const, reps: [3, 2, 5] },
    { aggregate: "min" as const, reps: [5, 2, 5] },
    { aggregate: "last" as const, reps: [3, 2, 5] },
  ])(
    "gives another field of the entry that $aggregate takes, in each group",
    ({ aggregate, reps }) => {
      const outcome = runMetric({
        metric: {
          aggregate: "last",
          field: "reps",
          from: "2026-01-01",
          groupBy: { field: "exercise" },
        },
        fields: gymFields,
        rows: gymRows,
        today,
        ofEntry: { aggregate, field: "weight" },
      });

      expect(outcome).toMatchObject({
        answer: { result: { groups: reps.map((value) => ({ value })) } },
      });
    }
  );

  it("do I read less on gym days: groups by the days of another Routine", () => {
    const readFields: readonly TrackerField[] = [
      { key: "done", type: "done" },
      { key: "minutes", type: "duration" },
    ];
    const gymDays: RoutineDays = {
      name: "Gym",
      days: new Set(["2026-12-01", "2026-12-03"]),
    };
    const input = {
      fields: readFields,
      rows: [
        read("2026-11-30", 30),
        read("2026-12-01", 10),
        read("2026-12-02", 40),
        read("2026-12-03", 20),
      ],
      routineDays: gymDays,
    };
    expect(
      groupsOf(
        run(
          {
            aggregate: "average",
            field: "minutes",
            groupBy: { routineDays: "gym" },
          },
          input
        )
      )
    ).toStrictEqual([
      ["on Gym days", 15],
      ["on other days", 35],
    ]);
    expect(
      groupsOf(
        run(
          {
            aggregate: "done_rate",
            from: "2026-11-30",
            to: "2026-12-06",
            groupBy: { routineDays: "gym" },
          },
          input
        )
      )
    ).toStrictEqual([
      ["on Gym days", 1],
      ["on other days", 0.4],
    ]);
  });

  it("a done rate by period counts each day of the group", () => {
    expect(
      groupsOf(
        run(
          {
            aggregate: "done_rate",
            from: "2026-11-23",
            to: "2026-12-06",
            groupBy: { period: "week" },
          },
          onSleep
        )
      )
    ).toStrictEqual([
      ["week of 2026-11-23", 0],
      ["week of 2026-11-30", 1],
    ]);
  });

  it("labels and sorts number groups as rounded numbers", () => {
    expect(
      groupsOf(run({ aggregate: "count", groupBy: { field: "e1rm" } }))
    ).toStrictEqual([
      ["81.67", 1],
      ["90", 1],
      ["93.3", 1],
      ["93.33", 1],
      ["116.67", 1],
      ["149.33", 1],
    ]);
  });

  it("refuses an unknown Routine for routineDays", () => {
    expect(
      run({ aggregate: "count", groupBy: { routineDays: "gone" } })._tag
    ).toBe("Invalid");
  });
});

describe("compare two periods", () => {
  it("gives both values and the difference", () => {
    expect(
      resultOf(
        run(
          {
            aggregate: "average",
            field: "hours",
            from: "2026-12-04",
            to: "2026-12-06",
            compareTo: { from: "2026-11-30", to: "2026-12-03" },
          },
          onSleep
        )
      )
    ).toStrictEqual({
      first: { from: "2026-12-04", to: "2026-12-06", value: 8, rows: 3 },
      second: { from: "2026-11-30", to: "2026-12-03", value: 6.75, rows: 4 },
      difference: 1.25,
    });
  });
});

describe("limits and refusals", () => {
  it("reads at most 10,000 entries", () => {
    expect(run({ aggregate: "count" }, { rows: many(10_000) })._tag).toBe(
      "Answered"
    );
    expect(run({ aggregate: "count" }, { rows: many(10_001) })).toMatchObject({
      _tag: "OverLimit",
      reason: expect.stringContaining("10000"),
    });
  });

  it("makes at most 50 groups", () => {
    expect(doneRateByDay("2026-10-18", "2026-12-06")._tag).toBe("Answered");
    expect(doneRateByDay("2026-10-17", "2026-12-06")).toMatchObject({
      _tag: "OverLimit",
      reason: expect.stringContaining("51 groups"),
    });
  });

  it("refuses a range of more than 10,000 days", () => {
    expect(
      run({ aggregate: "done_rate", from: "1990-01-01" }, onSleep)._tag
    ).toBe("OverLimit");
  });

  it("takes at most 10 filters and 5 derived fields", () => {
    const filter = { field: "reps", op: ">", value: 0 } as const;
    expect(
      run({
        aggregate: "count",
        where: Array.from({ length: 10 }, () => filter),
      })._tag
    ).toBe("Answered");
    expect(
      run({
        aggregate: "count",
        where: Array.from({ length: 11 }, () => filter),
      })
    ).toMatchObject({ _tag: "OverLimit" });
    expect(
      run({
        aggregate: "count",
        derived: Array.from({ length: 6 }, (_, index) => ({
          key: `d${index}`,
          expression: "reps",
        })),
      })
    ).toMatchObject({ _tag: "OverLimit" });
  });

  it("allows 1 level of derived fields", () => {
    expect(
      run({
        aggregate: "max",
        field: "per_set",
        derived: [{ key: "per_set", expression: "volume / sets" }],
      })
    ).toMatchObject({
      _tag: "OverLimit",
      reason: expect.stringContaining("1 level"),
    });
    expect(
      run({
        aggregate: "max",
        field: "b",
        derived: [
          { key: "a", expression: "weight * 2" },
          { key: "b", expression: "a + 1" },
        ],
      })._tag
    ).toBe("OverLimit");
  });

  it.each([
    {
      kind: "compare_with_group",
      metric: {
        aggregate: "count",
        groupBy: { period: "week" },
        compareTo: { from: "2026-01-01", to: "2026-01-31" },
      },
    },
    {
      kind: "streak_by_group",
      metric: { aggregate: "streak", groupBy: { period: "month" } },
    },
    {
      kind: "done_rate_by_field",
      metric: { aggregate: "done_rate", groupBy: { field: "exercise" } },
    },
  ] as const)("cannot compute $kind yet", ({ kind, metric }) => {
    expect(run(metric)).toMatchObject({ _tag: "Unsupported", kind });
  });

  it("says that a streak needs done, for a Routine that logs only numbers", () => {
    const fields = gymFields.filter(({ type }) => type !== "done");

    expect(run({ aggregate: "streak" }, { fields })).toEqual({
      _tag: "Invalid",
      problems: [expect.stringContaining("needs a Routine that logs done")],
    });
  });

  it.each([
    { when: "sum of a text", metric: { aggregate: "sum", field: "exercise" } },
    { when: "best with no field", metric: { aggregate: "best" } },
    {
      when: "a streak with a field",
      metric: { aggregate: "streak", field: "weight" },
    },
    {
      when: "from after to",
      metric: { aggregate: "count", from: "2026-12-06", to: "2026-12-01" },
    },
    {
      when: "a derived key that is a field",
      metric: {
        aggregate: "count",
        derived: [{ key: "reps", expression: "weight" }],
      },
    },
    {
      when: "a derived field of a text",
      metric: {
        aggregate: "count",
        derived: [{ key: "bad", expression: "exercise * 2" }],
      },
    },
  ] as const)("is invalid: $when", ({ metric }) => {
    expect(run(metric)._tag).toBe("Invalid");
  });
});
