import { describe, expect, it } from "vitest";

import type { BrowserElement } from "../../src/browser/browser-look.ts";
import { coveredDetailOf } from "../../src/browser/covered-element.ts";

const button = (name: string, number = 1): BrowserElement => ({
  number,
  kind: "button",
  name,
  states: ["enabled"],
});

describe(coveredDetailOf, () => {
  it("names the elements of the part that covers", () => {
    expect(coveredDetailOf([button("Reject all"), button("")])).toContain(
      'That part has: button "Reject all". Close it'
    );
  });

  it("names only the first and the last elements of a long part", () => {
    const names = ["1", "2", "3", "4", "5", "6", "7", "8"];
    const detail = coveredDetailOf(names.map((name) => button(name)));

    expect(detail).toContain(
      'button "1", button "2", button "3", button "6", button "7", button "8", and more'
    );
    expect(detail).not.toContain('"4"');
  });

  it("tells to use a different way when the part has no named element", () => {
    expect(coveredDetailOf([button("")])).toContain("use a different way");
  });
});
