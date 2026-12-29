import { DateTime, Option } from "effect";
import { describe, expect, it } from "vitest";

import { nextOccurrence } from "../../src/time/next-occurrence.ts";
import { endOfQuietHours } from "../../src/time/quiet-hours.ts";
import { flowBehaviorAt } from "./flow-behavior.ts";

const warsaw = Option.getOrThrow(DateTime.zoneMakeNamed("Europe/Warsaw"));

const hourMillis = 3_600_000;

const everyHourOf = (day: string) =>
  Array.from({ length: 24 }, (_, hour) =>
    DateTime.add(DateTime.makeUnsafe(`${day}T00:59:30Z`), { hours: hour })
  );

describe("flowBehaviorAt", () => {
  it.each([...everyHourOf("2026-01-15"), ...everyHourOf("2026-07-15")])(
    "has no Quiet Hours and no daily Brief near a run at %s",
    (now) => {
      const { quietHours } = flowBehaviorAt(now);
      const briefDueAt = nextOccurrence(
        { _tag: "Daily", time: quietHours.end },
        now,
        warsaw
      );
      expect(Option.isNone(endOfQuietHours(quietHours, now, warsaw))).toBe(
        true
      );
      expect(
        DateTime.toEpochMillis(briefDueAt) - DateTime.toEpochMillis(now)
      ).toBeGreaterThan(8 * hourMillis);
    }
  );
});
