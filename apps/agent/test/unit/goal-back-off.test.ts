import { describe, expect, it } from "vitest";

import { goalBackOffOf } from "../../src/quiet-look/goal-back-off.ts";
import type { GoalHelp } from "../../src/quiet-look/goal-help.ts";

const helpIn = (
  messageEventId: string,
  kind: GoalHelp["kind"],
  outcome: "answered" | "ignored"
): GoalHelp => ({
  helpId: `${messageEventId}-${kind}`,
  goalPlanId: "plan",
  lookEventId: "look",
  kind,
  text: "help",
  trustLevel: "owner",
  sourceIds: [],
  urgent: false,
  createdAt: "2026-12-16T10:00:00.000Z",
  settledAt: "2026-12-17T10:00:00.000Z",
  messageEventId,
  outcome,
});

describe("the ignored messages of a goal", () => {
  it.each([
    ["one Brief with an answer and a suggestion", ["ignored"], "None"],
    ["two such Briefs", ["ignored", "ignored"], "QuietUntil"],
    ["three such Briefs", ["ignored", "ignored", "ignored"], "IgnoredAgain"],
    ["a late tap on the first of two", ["answered", "ignored"], "None"],
  ] as const)("%s", (_case, answersOfResults, backOff) => {
    const helps = answersOfResults.flatMap((outcome, index) => [
      helpIn(`brief-${index}`, "result", outcome),
      helpIn(`brief-${index}`, "watch", "ignored"),
    ]);
    expect(goalBackOffOf(helps)._tag).toBe(backOff);
  });
});
