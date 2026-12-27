import { describe, expect, it } from "vitest";

import { browserMoveTools } from "../../src/browser-task/browser-moves.ts";
import {
  holdsContactValue,
  urlHoldsEmail,
} from "../../src/browser-task/contact-values.ts";
import { openRuleOf } from "../../src/browser-task/open-rule.ts";
import {
  numbersNotIn,
  quotesNotUsableIn,
} from "../../src/browser-task/page-quotes.ts";
import { classOfStep } from "../../src/browser-task/step-class.ts";
import { unusableMark } from "../../src/browser/browser-look.ts";
import type { BrowserElement } from "../../src/browser/browser-look.ts";
import type { BrowserStep } from "../../src/browser/browser-step.ts";

const element = (
  number: number,
  more: Partial<BrowserElement> = {}
): BrowserElement => ({
  number,
  kind: "button",
  name: `Element ${number}`,
  states: ["enabled"],
  ...more,
});

const elements = [
  element(1),
  element(2, { kind: "field", asksFor: "phone" }),
  element(3, { tapReason: "sends_form" }),
  element(4, { kind: "file_upload" }),
  element(5, { kind: "field" }),
];

describe("the class of a step", () => {
  it.each<[string, BrowserStep, string | undefined]>([
    ["a plain click", { _tag: "Click", element: 1 }, undefined],
    ["a filter value", { _tag: "Type", element: 5, text: "3000" }, undefined],
    ["a date", { _tag: "Type", element: 5, text: "2026-12-31" }, undefined],
    [
      "a click in a personal field",
      { _tag: "Click", element: 2 },
      "asks_phone",
    ],
    [
      "an option of a personal field",
      { _tag: "Choose", element: 2, option: "+48" },
      "asks_phone",
    ],
    [
      "the button of a personal form",
      { _tag: "Click", element: 3 },
      "sends_form",
    ],
    ["an upload", { _tag: "Click", element: 4 }, "uploads_file"],
    [
      "an email address in a search field",
      { _tag: "Type", element: 5, text: "ana@example.com" },
      "sends_contact",
    ],
    [
      "a phone number in a search field",
      { _tag: "Type", element: 5, text: "+48 600 100 200" },
      "sends_contact",
    ],
    [
      "an address with an encoded email address",
      { _tag: "Open", url: "https://a.test/?q=ana%40example.com" },
      "sends_contact",
    ],
    ["a scroll", { _tag: "Scroll", direction: "down" }, undefined],
    ["a step back", { _tag: "Back" }, undefined],
  ])("%s", (_name, step, reason) => {
    expect(classOfStep(step, { elements })).toEqual(
      reason === undefined ? { _tag: "Look" } : { _tag: "Commit", reason }
    );
  });
});

const click = (number: number) => ({ _tag: "Click", element: number }) as const;

describe("what the model says about a click", () => {
  it("makes a step stricter and never less strict", () => {
    expect(
      classOfStep(click(1), { elements }, { modelSaysItSends: true })
    ).toEqual({
      _tag: "Commit",
      reason: "unknown_effect",
    });
    expect(classOfStep(click(3), { elements }, {})).toEqual({
      _tag: "Commit",
      reason: "sends_form",
    });
  });
});

describe("a contact value", () => {
  it.each([
    "ana@example.com",
    "call 600 100 200 today",
    "+48600100200",
    "0048 600-100-200",
  ])("finds %s", (text) => {
    expect(holdsContactValue(text)).toBe(true);
  });

  it.each([
    "Flats for at most 3000 zł",
    "from 2026-12-31 to 2027-01-04",
    "31.12.2026 18:30, 2 people",
    "ISBN 978",
  ])("leaves %s", (text) => {
    expect(holdsContactValue(text)).toBe(false);
  });

  it("does not take an @ in the path of a map as an email address", () => {
    expect(urlHoldsEmail("https://maps.test/@52.2,21.0,15z")).toBe(false);
  });
});

describe("the open rule", () => {
  it("is free before the first page and then permits only known and seen addresses", () => {
    const rule = openRuleOf(["https://a.test"]);
    expect(rule.permits("https://b.test/new")).toBe(true);
    rule.sawPage("https://a.test/");
    expect(rule.permits("https://b.test/new")).toBe(false);
    expect(rule.permits("https://a.test/")).toBe(true);
    rule.sawPage("https://a.test/list");
    expect(rule.permits("https://a.test/list")).toBe(true);
  });
});

describe("the quotes of an answer", () => {
  const look = {
    text: "Times on Monday\n~~11:00~~\n12:00\nA table for 2 is free at 19:00.",
    elements: [
      element(1, { name: "09:00", states: ["crossed_out"] }),
      element(2, { name: "09:30", states: ["disabled"] }),
      element(3, { name: "10:00" }),
    ],
  };

  it("accepts only text that the page shows as usable", () => {
    expect(
      quotesNotUsableIn(look, [
        "times on  monday",
        "10:00",
        "12:00",
        "free at 19:00",
        "09:00",
        "09:30",
        "11:00",
        "14:15",
        "",
      ])
    ).toEqual(["09:00", "09:30", "11:00", "14:15", ""]);
  });
});

describe("the numbers of an answer", () => {
  const look = {
    text: `Dr Nowak\n19:00\n${unusableMark}18:45${unusableMark}\n1 250 zł`,
    elements: [],
  };

  it("must be on the page as it is now, in the goal, or in the time", () => {
    expect(
      numbersNotIn(
        look,
        "Dr Nowak on 9 January: 18:45, 19:00, and 19:30, 1 250 zł",
        ["Free visits on 09.01"]
      )
    ).toEqual(["18", "45", "30"]);
  });

  it("can count the lines of a list", () => {
    expect(
      numbersNotIn(look, "Visits: 1) 19:00, 2) none\n3. none", [])
    ).toEqual([]);
  });
});

describe("the moves of the model", () => {
  it.each(Object.entries(browserMoveTools))(
    "%s has an object input schema, which Claude requires",
    async (_name, { inputJsonSchema }) => {
      expect(await inputJsonSchema()).toMatchObject({ type: "object" });
    }
  );
});
