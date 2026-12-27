import { describe, expect, it } from "vitest";

import {
  appearedOn,
  pageViewOf,
  withoutNumberMarks,
} from "../../src/browser-task/page-view.ts";
import type { BrowserElement } from "../../src/browser/browser-look.ts";

const element = (
  number: number,
  name: string,
  more: Partial<BrowserElement> = {}
): BrowserElement => ({
  number,
  kind: "button",
  name,
  states: ["enabled"],
  ...more,
});

const enough = 1000;

describe(pageViewOf, () => {
  it("puts each number at its element, and names only what the text does not say", () => {
    const elements = [
      element(1, "Dr Nowak dermatologist", { kind: "link" }),
      element(2, "", { kind: "link" }),
      element(3, "Close the window"),
      element(4, "Highest price", { kind: "field", value: "3000" }),
      element(5, "10:00", { states: ["enabled", "selected"] }),
      element(6, "11:00", { states: ["disabled"] }),
      element(7, "Balcony", { kind: "checkbox" }),
    ];
    const parts = [
      "Doctors\n",
      1,
      "Dr Nowak\ndermatologist\n",
      2,
      3,
      "x\nPrice ",
      4,
      "\n",
      5,
      "10:00\n",
      6,
      "~~11:00~~\n",
      7,
      "Balcony",
    ];

    expect(pageViewOf({ parts, elements }, enough)).toBe(
      [
        "Doctors",
        "[1] Dr Nowak",
        "dermatologist",
        '[3 button "Close the window"] x',
        'Price [4 field "Highest price"; value "3000"] ',
        "[5 selected] 10:00",
        "~~11:00~~",
        '[7 checkbox "Balcony"] Balcony',
      ].join("\n")
    );
  });

  it("marks a click with an unknown effect as careful only when code can stop sending", () => {
    const elements = [
      element(1, "Book", { tapReason: "unknown_effect" }),
      element(2, "Pay now", { tapReason: "lasting_effect" }),
    ];
    const look = { parts: [1, "Book ", 2, "Pay now"], elements };

    expect(pageViewOf(look, enough, true)).toBe(
      "[1 careful] Book [2 stops] Pay now"
    );
    expect(pageViewOf(look, enough)).toBe("[1 stops] Book [2 stops] Pay now");
  });

  it("marks an element that a step would stop at", () => {
    const elements = [
      element(1, "Send", { tapReason: "sends_form" }),
      element(2, "Your email", { kind: "field", asksFor: "email" }),
      element(3, "Close"),
    ];

    expect(
      pageViewOf(
        { parts: [1, "Send\n", 2, "\n", 3, "Close"], elements },
        enough
      )
    ).toBe(
      [
        "[1 stops] Send",
        '[2 field "Your email"; asks for personal data: email] ',
        "[3] Close",
      ].join("\n")
    );
  });

  it("keeps the end of a long page, where a dialog can stand", () => {
    const view = pageViewOf(
      { parts: [`Start ${"line ".repeat(500)}Accept cookies`], elements: [] },
      100
    );

    expect(view).toMatch(/^Start .*\n\[A part of the page is cut here\.\]\n/u);
    expect(view.endsWith("Accept cookies")).toBe(true);
  });
});

describe(withoutNumberMarks, () => {
  it("removes the numbers that a copy of the view can hold", () => {
    expect(
      withoutNumberMarks('Tomorrow\n[5 selected] 10:00\n[4 field "Price"] zł')
    ).toBe("Tomorrow\n10:00\nzł");
  });
});

describe(appearedOn, () => {
  const url = "https://trains.example/";
  const field = element(1, "From", { kind: "field" });
  const suggestion = element(2, "Kraków Główny", { kind: "link" });

  it("names the suggestions that came with a step on the same page", () => {
    expect(
      appearedOn(
        { url, elements: [field, suggestion, element(3, "")] },
        { url, elements: [field] }
      )
    ).toStrictEqual([suggestion]);
  });

  it("names nothing on a different page", () => {
    expect(
      appearedOn(
        { url, elements: [suggestion] },
        { url: "https://trains.example/start", elements: [field] }
      )
    ).toStrictEqual([]);
  });
});
