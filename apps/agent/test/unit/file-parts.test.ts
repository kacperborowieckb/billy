import { describe, expect, it } from "vitest";

import {
  filePartsOf,
  maxFilePartCharacters,
} from "../../src/file/file-parts.ts";

describe("the parts of an extract", () => {
  it.each([
    { name: "with no line break", text: "a".repeat(20_000) },
    { name: "with lines", text: `${"line\n".repeat(4000)}end` },
    { name: "with a pair at the cut", text: `a${"😀".repeat(9000)}` },
  ])("keep all of a text $name, each part bounded", ({ text }) => {
    const parts = filePartsOf(text);

    expect(parts.join("")).toBe(text);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(maxFilePartCharacters);
      expect(part.isWellFormed()).toBe(true);
    }
  });
});
