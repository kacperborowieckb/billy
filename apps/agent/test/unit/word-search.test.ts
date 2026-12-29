import { describe, expect, it } from "vitest";

import { matchesWholeWords } from "../../src/code-mode/word-search.ts";

describe("a whole-word search of a Script", () => {
  it.each([
    ["Dentist on Tuesday", "dentist", true],
    ["the dentist's bill", "dentist", true],
    ["Dentists near me", "dentist", false],
    ["Zahnärztin am Montag", "zahnarztin", true],
    ["Łódź, paragon", "lodz", true],
    ["PARAGON FISKALNY", "paragon fiskalny", true],
    ["fiskalny paragon", "paragon fiskalny", false],
    ["any text", "   ", false],
  ])("%s with %s is %s", (text, query, expected) => {
    expect(matchesWholeWords(text, query)).toBe(expected);
  });
});
