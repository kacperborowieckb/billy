import { describe, expect, it } from "vitest";

import {
  choicesOf,
  choicesToCheck,
} from "../../src/prepared-form/path-choices.ts";
import type { PathChoice } from "../../src/prepared-form/path-choices.ts";
import type { SavedStep } from "../../src/prepared-form/saved-path.ts";

const click = (name: string, month?: string): SavedStep => ({
  _tag: "Click",
  element: { kind: "button", name, occurrence: 0 },
  ...(month === undefined ? {} : { month }),
});

const bookingPath: readonly SavedStep[] = [
  { _tag: "Open", url: "https://place.test/" },
  click("Accept cookies"),
  click("12"),
  click("13"),
  click("Wybierz 2 gości"),
  click("13:00"),
];

const shownOf = (choices: readonly PathChoice[]) =>
  choices.map(({ shown }) => shown);

describe("the choices on the way to a form", () => {
  it("keeps the newest choice of each kind", () => {
    expect(shownOf(choicesOf(bookingPath))).toStrictEqual([
      "13",
      "Wybierz 2 gości",
      "13:00",
    ]);
  });

  it("forgets a choice that the browser went back from", () => {
    expect(
      shownOf(choicesOf([...bookingPath, { _tag: "Back" }, click("14:00")]))
    ).toStrictEqual(["13", "Wybierz 2 gości", "14:00"]);
  });

  it("does not name a box as chosen, because the click can switch it off", () => {
    expect(
      choicesOf([
        {
          _tag: "Click",
          element: {
            kind: "checkbox",
            name: "Insurance for 15 zł",
            occurrence: 0,
          },
        },
      ])
    ).toStrictEqual([]);
  });

  it("starts again when a page is opened", () => {
    expect(
      choicesOf([...bookingPath, { _tag: "Open", url: "https://place.test/" }])
    ).toStrictEqual([]);
  });

  it("asks to check only what the facts do not say", () => {
    expect(
      shownOf(
        choicesToCheck(bookingPath, [
          { kind: "date", quote: "Sun, 13.12.2026" },
          { kind: "time", quote: "3:00 - 15:00" },
        ])
      )
    ).toStrictEqual(["Wybierz 2 gości", "13:00"]);
  });

  it("compares a choice with no number by its words", () => {
    const path: readonly SavedStep[] = [
      {
        _tag: "Choose",
        element: { kind: "select", name: "Place", occurrence: 0 },
        option: "In the garden",
      },
    ];

    expect(
      choicesToCheck(path, [{ kind: "other", quote: "Table in the garden" }])
    ).toStrictEqual([]);
    expect(shownOf(choicesToCheck(path, []))).toStrictEqual([
      "Place: In the garden",
    ]);
  });

  it("is clear about a bare day only with the month that the page showed", () => {
    expect(
      choicesOf([click("13"), click("14", "December 2026")])
    ).toMatchObject([{ shown: "14 December 2026", isClear: true }]);
    expect(choicesOf([click("13")])).toMatchObject([{ isClear: false }]);
  });
});
