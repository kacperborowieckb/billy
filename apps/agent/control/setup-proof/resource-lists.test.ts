import { describe, expect, it } from "vitest";

import { differenceOf, renderDifference } from "./resource-lists.ts";

describe("differenceOf", () => {
  it("is empty when the lists are equal", () => {
    const lists = { "Workers scripts": ["billy-agent"], Queues: [] };
    expect(differenceOf(lists, { ...lists })).toEqual([]);
  });

  it("names what stays and what is gone, by kind", () => {
    const before = { "Workers scripts": ["billy-agent"], Queues: [] };
    const after = {
      "Workers scripts": ["billy-agent", "billy-test-1-agent"],
      Queues: [],
      "R2 buckets": ["billy-test-1-files"],
    };
    const differences = differenceOf(before, after);
    expect(differences).toEqual([
      { kind: "R2 buckets", added: ["billy-test-1-files"], removed: [] },
      { kind: "Workers scripts", added: ["billy-test-1-agent"], removed: [] },
    ]);
    expect(renderDifference(differences)).toBe(
      [
        "R2 buckets:",
        "  + billy-test-1-files",
        "Workers scripts:",
        "  + billy-test-1-agent",
      ].join("\n")
    );
  });

  it("names a resource that the run removed", () => {
    expect(differenceOf({ Queues: ["jobs"] }, { Queues: [] })).toEqual([
      { kind: "Queues", added: [], removed: ["jobs"] },
    ]);
  });
});
