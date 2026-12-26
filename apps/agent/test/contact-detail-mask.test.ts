import { describe, expect, it } from "vitest";

import {
  contactDetailMark,
  contactDetailMaskOf,
} from "../src/contact-details/contact-detail-mask.ts";
import type { MaskedDetail } from "../src/contact-details/contact-detail-mask.ts";

const details: readonly MaskedDetail[] = [
  { name: "name", value: "Zofia Testowa" },
  { name: "email", value: "zofia.testowa@example.test" },
  { name: "phone", value: "+48 555 010 203" },
  { name: "address", value: 'ul. "Próbna" 12/3, 00-999 Testowo' },
];

const masked = (text: string, kept: readonly MaskedDetail[] = details) =>
  contactDetailMaskOf(kept)?.(text) ?? text;

describe("the mask of the Contact Details", () => {
  it.each([
    ["the exact name", "Zofia Testowa"],
    ["the name in another case", "ZOFIA  testowa"],
    ["the exact address of a mail", "zofia.testowa@example.test"],
    ["an address of a mail in a URL", "zofia.testowa%40example.test"],
    ["the exact phone number", "+48 555 010 203"],
    ["a phone number with no spaces", "48555010203"],
    ["a phone number with no country code", "555-010-203"],
    ["the postal address", 'ul. "Próbna" 12/3, 00-999 Testowo'],
    ["the postal address in two lines", 'ul. "Próbna" 12/3\n00-999 Testowo'],
    ["one line of the postal address", "00-999 Testowo"],
  ])("hides %s", (_, text) => {
    expect(masked(text)).not.toMatch(/zofia|555|999|próbna/iu);
    expect(masked(`before\n${text} after`)).toBe(
      `before\n${masked(text)} after`
    );
  });

  it("hides values that are escaped in JSON text", () => {
    const text = JSON.stringify({
      note: `first line\n${details.map(({ value }) => value).join("\n")}`,
      nested: JSON.stringify({ to: 'ul. "Próbna" 12/3\n00-999 Testowo' }),
    });

    expect(masked(text)).not.toMatch(/zofia|555|999|próbna/iu);
  });

  it("keeps text that only looks like a value", () => {
    const text =
      "Zofia met Testowa at 15:55, order 5550102039, joanna@example.test";

    expect(masked(text)).toBe(text);
  });

  it("hides a name of one word only as the Owner wrote it", () => {
    expect(
      masked("Will comes, but I will not", [{ name: "name", value: "Will" }])
    ).toBe(`${contactDetailMark} comes, but I will not`);
  });
});
