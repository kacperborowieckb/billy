import { describe, expect, it } from "vitest";

import {
  futureDaysTypedIn,
  typedValuesOfScript,
} from "../../src/billy-page/typed-script-values.ts";

const scriptOf = (body: string) => `async function run(api) { ${body} }`;

describe("the typed days of a Script", () => {
  it("finds a day after today in each form, and permits a day of the past", () => {
    expect(
      futureDaysTypedIn(
        scriptOf(
          'const since = "2026-11-01"; const start = Date.UTC(2027, 2, 7); const end = new Date("2027-04-09T00:00:00Z"); const old = new Date(2025, 0, 1); const last = "9999-12-31";'
        ),
        "2026-12-24"
      )
    ).toEqual(["2027-03-07", "2027-04-09"]);
  });
});

describe("the typed values of a Script", () => {
  it("finds a day, a text, and a number that the Script returns as typed", () => {
    const script = scriptOf(
      'const plantedOn = "2027-04-12"; const beds = 14; return { values: { plantedOn, beds, liters: 2.5, goal: "1 h 20 min" } };'
    );

    expect(
      typedValuesOfScript(script, {
        plantedOn: "2027-04-12",
        beds: 14,
        liters: 2.5,
        goal: "1 h 20 min",
      })
    ).toEqual(["2027-04-12", "14", "2.5", "1 h 20 min"]);
  });

  it("finds a typed value inside a list", () => {
    expect(
      typedValuesOfScript(
        scriptOf('return { values: { beds: [{ name: "North", size: 12 }] } };'),
        { beds: [{ name: "North", size: 12 }] }
      )
    ).toEqual(["12"]);
  });

  it("permits values that the Script reads or computes", () => {
    const script = scriptOf(
      'const days = 7; const from = "2026-12-01"; let total = 0; for (const { values, day } of await api.entries("0c5b8a3e-1111-4222-8333-444455556666")) { if (day > from) total += values.km; } return { values: { total, week: api.today.slice(0, 10), kind: "A4 beds", perDay: total / days } };'
    );

    expect(
      typedValuesOfScript(script, {
        total: 7,
        week: "2026-12-24",
        kind: "A4 beds",
        perDay: 1,
        trackerId: "0c5b8a3e-1111-4222-8333-444455556666",
      })
    ).toEqual([]);
  });

  it("permits the start of a counter", () => {
    expect(
      typedValuesOfScript(
        scriptOf("return { values: { runs: 0, days: 1 } };"),
        {
          runs: 0,
          days: 1,
        }
      )
    ).toEqual([]);
  });
});
