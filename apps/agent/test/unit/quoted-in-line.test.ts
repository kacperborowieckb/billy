import { describe, expect, it } from "vitest";

import { quotedInLine } from "../../src/receipt/quoted-in-line.ts";

describe("quotedInLine", () => {
  it.each([
    { text: "Call the dentist.", shown: "Call the dentist" },
    { text: "Call the dentist...", shown: "Call the dentist" },
    { text: "Buy milk, eggs! ", shown: "Buy milk, eggs" },
    { text: "Call the dentist", shown: "Call the dentist" },
    { text: "Pay Ana. Then Bob.", shown: "Pay Ana. Then Bob" },
  ])("drops the end punctuation of $text", ({ text, shown }) => {
    expect(quotedInLine(text)).toBe(shown);
  });
});
