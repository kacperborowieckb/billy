import { describe, expect, it } from "vitest";

import {
  deltaText,
  monthWindow,
  weekWindow,
} from "../../src/routine/routine-progress.ts";

describe("the windows of a pinned Metric", () => {
  it("starts the Week window on the Monday 7 weeks before this week", () => {
    expect(weekWindow.fromOf("2026-12-06")).toBe("2026-10-12");
    expect(weekWindow.fromOf("2026-12-07")).toBe("2026-10-19");
  });

  it("starts the Month window on the first day 5 months back, across a new year", () => {
    expect(monthWindow.fromOf("2026-02-15")).toBe("2025-09-01");
    expect(monthWindow.fromOf("2026-12-31")).toBe("2026-07-01");
  });

  it("compares the last two periods in the delta line", () => {
    expect(deltaText([1, 3, 5], "last week")).toBe("+2 vs last week");
    expect(deltaText([4, 1.5], "last month")).toBe("-2.5 vs last month");
    expect(deltaText([2, 2], "last week")).toBe("Same as last week");
  });
});
