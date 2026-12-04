import { DateTime } from "effect";
import { describe, expect, it } from "vitest";

import { spanOfWindow } from "../../src/cost-limit/cost-limit-window.ts";

const warsaw = DateTime.zoneMakeNamedUnsafe("Europe/Warsaw");

const spanAt = (window: "daily" | "monthly", iso: string) => {
  const span = spanOfWindow(window, DateTime.makeUnsafe(iso), warsaw);
  return {
    start: DateTime.formatIso(span.start),
    resetsAt: DateTime.formatIso(span.resetsAt),
  };
};

describe("the span of an Owner Cost Limit window", () => {
  it("starts the month at local midnight, after the UTC month has already ended", () => {
    expect(spanAt("monthly", "2026-12-31T23:30:00Z")).toEqual({
      start: "2026-12-31T23:00:00.000Z",
      resetsAt: "2027-01-31T23:00:00.000Z",
    });
  });

  it("keeps the previous local month while UTC is already in the next one", () => {
    expect(spanAt("monthly", "2026-11-30T23:30:00Z")).toEqual({
      start: "2026-11-30T23:00:00.000Z",
      resetsAt: "2026-12-31T23:00:00.000Z",
    });
  });

  it("resets the month across the change to summer time", () => {
    expect(spanAt("monthly", "2026-03-15T12:00:00Z")).toEqual({
      start: "2026-02-28T23:00:00.000Z",
      resetsAt: "2026-03-31T22:00:00.000Z",
    });
  });

  it("resets the day at the next local midnight, also on a day with a time change", () => {
    expect(spanAt("daily", "2026-03-29T12:00:00Z")).toEqual({
      start: "2026-03-28T23:00:00.000Z",
      resetsAt: "2026-03-29T22:00:00.000Z",
    });
  });

  it("resets at the start of the next window when local midnight does not exist", () => {
    const santiago = DateTime.zoneMakeNamedUnsafe("America/Santiago");
    const gapDay = spanOfWindow(
      "daily",
      DateTime.makeUnsafe("2026-09-06T12:00:00Z"),
      santiago
    );
    const nextDay = spanOfWindow("daily", gapDay.resetsAt, santiago);

    expect(DateTime.formatIso(gapDay.resetsAt)).toBe(
      DateTime.formatIso(nextDay.start)
    );
    expect(DateTime.formatIso(gapDay.resetsAt)).toBe(
      "2026-09-07T03:00:00.000Z"
    );
  });
});
