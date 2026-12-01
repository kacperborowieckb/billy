import { describe, expect, it } from "vitest";

import { changeOfDeclared } from "../../src/receipt/tool-change.ts";

interface Hours {
  readonly start?: string;
}

const isHours = (value: unknown): value is Hours =>
  typeof value === "object" &&
  value !== null &&
  (!("start" in value) || value.start === "09:00");

const changeOf = changeOfDeclared<Hours>(
  {
    words: "change to Quiet Hours",
    reads: ({ start }) => start === undefined,
  },
  isHours
);

describe("the change of a call of a tool that also reads", () => {
  it("is nothing for an input that the tool reads", () => {
    expect(changeOf({})).toBeUndefined();
  });

  it.each([
    { name: "that changes", input: { start: "09:00" } },
    { name: "that the tool cannot read", input: { start: "not-a-time" } },
  ])("is a change for an input $name", ({ input }) => {
    expect(changeOf(input)).toEqual({ words: "change to Quiet Hours" });
  });
});
