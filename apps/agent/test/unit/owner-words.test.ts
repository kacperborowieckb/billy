import { describe, expect, it } from "vitest";

import {
  rawValuesFoundInWords,
  valuesFoundInWords,
} from "../../src/routine/owner-words.ts";
import { yesOrNoHabitFields } from "../../src/routine/tracker-fields.ts";
import type { TrackerField } from "../../src/routine/tracker-fields.ts";

const runFields: readonly TrackerField[] = [
  ...yesOrNoHabitFields,
  { key: "distance", type: "number", unit: "km" },
  { key: "minutes", type: "duration" },
  { key: "route", type: "choice", options: ["Park", "River"] },
  { key: "feeling", type: "scale" },
  { key: "note", type: "text" },
  { key: "start", type: "time" },
];

const found = (values: Record<string, unknown>, words: string) =>
  rawValuesFoundInWords(runFields, values, words);

describe("A logged value in the Owner's words", () => {
  it.each([
    [{ distance: "5 km" }, "ran 5k"],
    [{ distance: 5 }, "ran 5 km today"],
    [{ distance: 5 }, "ran 5 today"],
    [{ distance: { amount: 5, unit: "km" } }, "ran 5 today"],
    [{ distance: 8.05 }, "ran 5 miles"],
    [{ distance: 8.5 }, "it was 8,5"],
    [{ minutes: 30 }, "read 30 min"],
    [{ minutes: 90 }, "1.5 hours of running"],
    [{ route: "Park" }, "ran in the park"],
    [{ feeling: 4 }, "felt like a 4"],
    [{ note: "legs tired" }, "Legs tired after the hill"],
    [{ start: "07:30" }, "started at 7:30"],
    [{ start: "19:00" }, "went at 7pm"],
    [{ done: false }, "skipped the run"],
    [{ done: false }, "didn't run"],
    [{ done: false }, "didn’t run"],
  ])("finds %j in %j", (values, words) => {
    expect(found(values, words)).toBe(true);
  });

  it.each([
    [{ distance: 10 }, "went for a run"],
    [{ distance: 5 }, "ran 5 miles"],
    [{ route: "River" }, "ran in the park"],
    [{ feeling: 4 }, "felt great"],
    [{ start: "07:30" }, "started early"],
    [{ done: false }, "ran 5k"],
    [{ note: "" }, "anything"],
    [{ unknown: 1 }, "1"],
    [{ feeling: 4 }, "felt like a 5"],
    [{ distance: 101 }, "ran 100 km"],
    [{ distance: 5 }, "it was -5"],
    [{ distance: 8.2 }, "ran 5 miles"],
    [{ distance: 5.004 }, "ran 5.001 km"],
    [{ distance: 5 }, "ran 5 lb"],
    [{ distance: 5 }, "ran −5 km"],
    [{ route: "Park" }, "parking was full"],
    [{ feeling: 5 }, "room5"],
  ])("does not find %j in %j", (values, words) => {
    expect(found(values, words)).toBe(false);
  });

  it("reads a number with no unit word as the unit of its field", () => {
    const freeUnitFields: readonly TrackerField[] = [
      { key: "amount", type: "number", unit: "" },
    ];
    const outsideUnit = { amount: { amount: 5, unit: "sentinelunits" } };
    expect(valuesFoundInWords(freeUnitFields, outsideUnit, "log 5")).toBe(
      false
    );
    expect(
      valuesFoundInWords(freeUnitFields, outsideUnit, "log 5 sentinelunits")
    ).toBe(true);
    expect(
      valuesFoundInWords(
        freeUnitFields,
        { amount: { amount: 5, unit: "otherunits" } },
        "log 5 sentinelunits"
      )
    ).toBe(false);
    const pageFields: readonly TrackerField[] = [
      { key: "read", type: "number", unit: "pages" },
    ];
    expect(
      valuesFoundInWords(
        pageFields,
        { read: { amount: 5, unit: "km" } },
        "read 5 pages"
      )
    ).toBe(false);
    expect(
      valuesFoundInWords(
        freeUnitFields,
        { amount: { amount: 5, unit: "" } },
        "log 5"
      )
    ).toBe(true);
    expect(
      valuesFoundInWords(
        runFields,
        { distance: { amount: 5, unit: " km " } },
        "ran 5"
      )
    ).toBe(true);
    const inMiles = { distance: { amount: 5, unit: "mi" } };
    expect(valuesFoundInWords(runFields, inMiles, "log 5")).toBe(false);
    expect(valuesFoundInWords(runFields, inMiles, "ran 5 miles")).toBe(true);
  });

  it("finds done in a done word, or in another value of the entry that the words hold", () => {
    expect(valuesFoundInWords(runFields, { done: true }, "did gym today")).toBe(
      true
    );
    expect(
      valuesFoundInWords(
        runFields,
        { done: true, distance: { amount: 5, unit: "km" } },
        "ran 5k"
      )
    ).toBe(true);
    expect(
      valuesFoundInWords(
        runFields,
        { done: true, distance: { amount: 5, unit: "km" } },
        "skip 5k"
      )
    ).toBe(false);
    expect(valuesFoundInWords(runFields, { done: true }, "gym was fun")).toBe(
      false
    );
  });
});
