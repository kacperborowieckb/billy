import { describe, expect, it } from "vitest";

import { isCutShortIn } from "../src/contact-details/contact-detail-whole.ts";

const phoneCut = (value: string, words: string) =>
  isCutShortIn({ name: "phone", value }, words);

const emailCut = (value: string, words: string) =>
  isCutShortIn({ name: "email", value }, words);

describe("a phone number in words", () => {
  it.each([
    ["+48 555 010", "My phone is +48 555 010 203"],
    ["555 010 203", "My phone is +48 555 010 203"],
    ["48 555 010 203", "My phone is +48 555 010 203"],
    ["+48 555-010", "My phone is +48 555-010-203"],
    ["+48.555.010", "My phone is +48.555.010.203"],
    ["+4855501020", "My phone is +48555010203"],
    ["555 0102", "My phone is (022) 555 0102"],
    ["555 0102", "My phone is 022 / 555 0102"],
    ["+48 555 010", "My phone is +48 555 010 – 203"],
  ])("is cut short: %s in %s", (value, words) => {
    expect(phoneCut(value, words)).toBe(true);
  });

  it.each([
    ["+48 555 010 203", "My phone is +48 555 010 203."],
    ["+48 555 010 203", "My phone is +48 555 010 203. 2 people will come."],
    ["+48 555 010 203", "Not +48 555 040 506 but +48 555 010 203, please"],
    ["+48 555 010 203", "+48 555 010 203 / +48 555 040 506"],
    ["555 010 203", "555 010 203, 555 040 506"],
    ["555 010 203", "555 010 203\n555 040 506"],
    ["(022) 555 0102", "Call me (at (022) 555 0102) after 5"],
  ])("is whole: %s in %s", (value, words) => {
    expect(phoneCut(value, words)).toBe(false);
  });

  it("is checked at once next to many invisible characters", () => {
    const invisible = "\uFEFF".repeat(5000);
    expect(phoneCut("+48 555 010 203", `+48 555 010 203${invisible}x`)).toBe(
      false
    );
  }, 2000);
});

describe("an email address in words", () => {
  it.each([
    ["zofia@example.test", "Write to zofia@example.test.pl"],
    ["zofia@example.test", "Write to zofia@example.test-shop.pl"],
    ["zofia@example.test", "Write to anna.zofia@example.test"],
    ["forms@example.test", "Write to zofia+forms@example.test"],
    ["zofia@example.test", "Write to _zofia@example.test"],
  ])("is cut short: %s in %s", (value, words) => {
    expect(emailCut(value, words)).toBe(true);
  });

  it.each([
    ["zofia@example.test", "Write to zofia@example.test."],
    ["zofia@example.test", "Write to Zofia@Example.test, please"],
    ["zofia@example.test", "Write to 'zofia@example.test' - not to Anna"],
    ["zofia@example.test", "anna@example.test/zofia@example.test"],
  ])("is whole: %s in %s", (value, words) => {
    expect(emailCut(value, words)).toBe(false);
  });
});

describe("a name or a postal address in words", () => {
  it("has no known end", () => {
    expect(
      isCutShortIn({ name: "name", value: "Zofia" }, "I am Zofia Testowa")
    ).toBe(false);
  });
});
