import { describe, expect, it } from "vitest";

import { valueNamesOf } from "../../src/billy-page/page-value-names.ts";

const valueOf = (
  source: string,
  data: Parameters<typeof valueNamesOf>[0][number]["data"]
) => ({ source, data }) as Parameters<typeof valueNamesOf>[0][number];

describe("the names of the values that the sources gave", () => {
  it("name each value and the fields of a list, and never a value", () => {
    const names = valueNamesOf([
      valueOf("runs", {
        result: { value: 21, groups: [{ group: "2026-W51", value: 8 }] },
      }),
      valueOf("best", {
        rows: [{ exercise: "Squat", reps: { amount: 8, unit: "" } }],
      }),
      valueOf("race", { day: "2027-03-07", plan: null, notes: ["a secret"] }),
    ]);

    expect(names).toEqual([
      "runs.result.value",
      "runs.result.groups (a list with group, value)",
      "best.rows (a list with exercise, reps.amount, reps.unit)",
      "race.day",
      "race.plan",
      "race.notes (a list)",
    ]);
  });
});
