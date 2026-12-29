import { describe, expect, it } from "vitest";

import {
  comparedRequestsOf,
  coverageProblemsOf,
  coverageReportOf,
} from "../request-comparison/request-comparison.ts";
import type {
  KnownGap,
  SentRequest,
} from "../request-comparison/request-comparison.ts";

const bytes = { system: "s", tool_definitions: "[]", messages: "[]" };

const sent: SentRequest = {
  task: "dream",
  kind: "dream",
  step: "first",
  bytes,
};

const gap: KnownGap = {
  kind: "dream",
  step: "first",
  reason: "no Trace keeps a dream",
};

const equal = comparedRequestsOf([sent], [{ ...sent, bytes }]);

const missing = comparedRequestsOf([sent], []);

describe("The coverage of the request comparison", () => {
  it("fails for a Model Task with no comparison", () => {
    expect(
      coverageProblemsOf({
        tasks: ["dream", "nap"],
        compared: equal,
        knownGaps: [],
      })
    ).toEqual(["nap: no request was compared"]);
  });

  it("fails for a Model Task with a difference and no known gap", () => {
    expect(
      coverageProblemsOf({ tasks: ["dream"], compared: missing, knownGaps: [] })
    ).toEqual([
      "dream, first step: the Trace does not give the sent request (no Trace has it)",
    ]);
  });

  it("passes for a known gap and lists it with its reason", () => {
    const coverage = {
      tasks: ["dream"],
      compared: missing,
      knownGaps: [gap],
    };

    expect(coverageProblemsOf(coverage)).toEqual([]);
    expect(coverageReportOf(coverage)).toContain(
      "dream, first step: no Trace keeps a dream"
    );
  });

  it("fails for a closed gap until its name is removed", () => {
    const coverage = { tasks: ["dream"], compared: equal };

    expect(coverageProblemsOf({ ...coverage, knownGaps: [gap] })).toEqual([
      "dream, first step: no compared request has this known gap, so remove its name",
    ]);
    expect(coverageProblemsOf({ ...coverage, knownGaps: [] })).toEqual([]);
  });

  it("does not hide a difference in a later step behind a gap of the first step", () => {
    const later = comparedRequestsOf([{ ...sent, step: "later" }], []);

    expect(
      coverageProblemsOf({
        tasks: ["dream"],
        compared: [...missing, ...later],
        knownGaps: [gap],
      })
    ).toHaveLength(1);
  });

  it("names the parts that differ from the closest stored request", () => {
    const [compared] = comparedRequestsOf(
      [sent],
      [
        { ...sent, bytes: { ...bytes, system: "t", messages: "[1]" } },
        { ...sent, bytes: { ...bytes, system: "t" } },
      ]
    );

    expect(compared).toMatchObject({
      isEqual: false,
      differences: ["system differs"],
    });
  });
});
