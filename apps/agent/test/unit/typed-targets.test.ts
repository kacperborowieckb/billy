import { describe, expect, it } from "vitest";

import {
  numbersInWords,
  typedTargetsIn,
} from "../../src/billy-page/typed-targets.ts";

const noNotes = new Set<number>();

describe("the typed targets of an expression", () => {
  it.each([
    { expression: "21.1 - km", targets: [21.1] },
    { expression: "km - 21.1", targets: [21.1] },
    { expression: "3 * 60 + 45 - minutes", targets: [3, 45] },
    { expression: "(21.1 - km) / 60", targets: [21.1] },
    { expression: "21.1", targets: [21.1] },
  ])(
    "finds the target of $expression in no Note",
    ({ expression, targets }) => {
      expect(typedTargetsIn(expression, noNotes)).toEqual(targets);
    }
  );

  it.each([
    "minutes / 60",
    "meters / 1000",
    "hours * 60 + minutes",
    "km * 0.621371",
    "minutes / km",
    "weight * 2",
    "100 - percent",
    "24 - hours",
    "celsius * 9 / 5 + 32",
    "e1rm(weight, reps) * 0.9",
    "-km",
    "1 - missed / planned",
  ])("permits the conversion %s", (expression) => {
    expect(typedTargetsIn(expression, noNotes)).toEqual([]);
  });

  it("finds a share of a target only when a Note has the number", () => {
    const share = "km / 21.1 * 100";

    expect(typedTargetsIn(share, noNotes)).toEqual([]);
    expect(typedTargetsIn(share, numbersInWords("Cel: 21,1 km."))).toEqual([
      21.1,
    ]);
  });

  it.each([
    { expression: "minutes / 60", note: "Run 60 minutes" },
    { expression: "weight * 2", note: "Train 2 times a week" },
    { expression: "protein * 4 + fat * 9", note: "4 meals on 9 May" },
    { expression: "celsius * 9 / 5 + 32", note: "Cold bath on 5 and 9 June" },
  ])(
    "permits $expression when a Note has the same number for another thing",
    ({ expression, note }) => {
      expect(typedTargetsIn(expression, numbersInWords(note))).toEqual([]);
    }
  );

  it("leaves an expression that code cannot read to the read of the source", () => {
    expect(typedTargetsIn("21.1 - ", noNotes)).toEqual([]);
  });
});
