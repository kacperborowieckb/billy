import { describe, expect, it } from "vitest";

import {
  differenceOf,
  linesNaming,
  orphanedSnapshots,
  renderDifference,
} from "./resource-lists.ts";

describe("differenceOf", () => {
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
});

describe("linesNaming", () => {
  const lists = {
    "Workers scripts": ["billy-agent", "billy-test-1-agent"],
    Workflows: ["billy-test-1-background-job (billy-test-1-agent)"],
    "Container images": ["billy-test-12-agent-ownercomputer-chrome:wrangler-a"],
  };

  it("finds each line that holds one of the names", () => {
    expect(
      linesNaming(lists, ["billy-test-1-agent", "billy-test-1-stand-in"])
    ).toEqual([
      "Workers scripts: billy-test-1-agent",
      "Workflows: billy-test-1-background-job (billy-test-1-agent)",
    ]);
  });
});

describe("the snapshot rule", () => {
  const before = {
    "Container applications": ["prod-agent-ownercomputer (app-prod)"],
    "Machine snapshots": ["s1 (app-prod)"],
  };
  const after = {
    "Container applications": ["prod-agent-ownercomputer (app-prod)"],
    "Machine snapshots": [
      "s2 (app-prod)",
      "s3 (app-throwaway)",
      "s4 (app-gone)",
    ],
  };

  it("fails for a new snapshot of an application that did not exist before", () => {
    expect(orphanedSnapshots(before, after)).toEqual([
      "Machine snapshots: s3 (app-throwaway)",
      "Machine snapshots: s4 (app-gone)",
    ]);
  });
});
