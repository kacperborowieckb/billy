import { describe, expect, it } from "vitest";

import { isAtATimeWithNoDate } from "../../src/prepared-form/day-words.ts";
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

  it("keeps a day in words, and the newest one wins", () => {
    expect(
      shownOf(choicesOf([click("Friday"), click("Tomorrow"), click("19:00")]))
    ).toStrictEqual(["Tomorrow", "19:00"]);
  });

  it("keeps a date beside a later choice that has a day in its name", () => {
    expect(
      shownOf(
        choicesOf([
          click("Sunday 28 December, 19:00"),
          click("Tomorrow"),
          click("Sunday brunch"),
        ])
      )
    ).toStrictEqual(["Sunday 28 December, 19:00", "Tomorrow", "Sunday brunch"]);
  });
});

describe("an offer at a time with no calendar date", () => {
  it.each([
    ["Tomorrow, 19:00", true],
    ["Jutro o 19:00", true],
    ["28 December 2026, 19:00", false],
    ["Montag, 28. Dezember, 19:00", false],
    ["Monday 2026-12-28", false],
  ])("%s", (quote, expected) => {
    expect(
      isAtATimeWithNoDate({ facts: [{ kind: "time", quote }], choices: [] })
    ).toBe(expected);
  });

  it("binds a day in words beside a date that was chosen before it", () => {
    expect(
      isAtATimeWithNoDate({
        facts: [{ kind: "time", quote: "Tomorrow, 19:00" }],
        choices: ["Tue 30 Dec", "Tomorrow"],
      })
    ).toBe(true);
  });

  it("does not bind a form with only a text", () => {
    expect(isAtATimeWithNoDate({ facts: [], choices: [] })).toBe(false);
  });
});
