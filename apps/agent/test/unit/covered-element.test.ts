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
});
