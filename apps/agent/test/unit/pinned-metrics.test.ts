import { Result } from "effect";
import { describe, expect, it } from "vitest";

import type { PinnedMetric } from "../../src/routine/pinned-metric.ts";
import {
  changedPinnedMetricsOf,
  maxPinnedMetrics,
  pinnedMetricsOf,
} from "../../src/routine/pinned-metrics.ts";
import {
  decodeManifest,
  encodeManifest,
} from "../../src/routine/routine-manifest.ts";
import { yesOrNoHabitFields } from "../../src/routine/tracker-fields.ts";
import type { TrackerField } from "../../src/routine/tracker-fields.ts";
import { workoutSetFieldsOf } from "../../src/routine/workout-set.ts";

const gymFields: readonly TrackerField[] = [
  ...yesOrNoHabitFields,
  ...workoutSetFieldsOf("kg"),
];

const manifestBeforePins = JSON.stringify({
  trackerIds: ["tracker-1"],
  checkIn: { scheduleId: "schedule-1", time: "21:00" },
  coachingLevel: "strong",
});

const topWeight: PinnedMetric = {
  name: "Top weight",
  query: { aggregate: "max", field: "weight" },
};

const namesOf = (pinned: readonly PinnedMetric[]) =>
  pinned.map(({ name }) => name);

const doneCount = (name: string): PinnedMetric => ({
  name,
  query: { aggregate: "count" },
});

describe("the pinned Metrics of a Routine version", () => {
  it("decodes a version from before stored pins and gives it the code defaults", () => {
    const manifest = decodeManifest(manifestBeforePins);

    expect(manifest.pinnedMetrics).toBeUndefined();
    expect(
      namesOf(pinnedMetricsOf(manifest.pinnedMetrics, gymFields))
    ).toStrictEqual(["Done days", "Volume"]);
    expect(
      namesOf(pinnedMetricsOf(manifest.pinnedMetrics, yesOrNoHabitFields))
    ).toStrictEqual(["Done days"]);
    expect(encodeManifest(manifest)).not.toContain("pinnedMetrics");
  });

  it("stores the pins, and an empty list stays empty", () => {
    const manifest = decodeManifest(manifestBeforePins);
    const pinnedAfter = (pinnedMetrics: readonly PinnedMetric[]) =>
      decodeManifest(encodeManifest({ ...manifest, pinnedMetrics }))
        .pinnedMetrics;

    expect(pinnedAfter([topWeight])).toStrictEqual([topWeight]);
    expect(pinnedMetricsOf(pinnedAfter([]), gymFields)).toStrictEqual([]);
  });

  it("replaces a pin that the same change unpins, by its name in any case", () => {
    const changed = changedPinnedMetricsOf([topWeight], gymFields, {
      unpin: ["top Weight"],
      pin: [doneCount("Top weight")],
    });

    expect(changed).toStrictEqual(Result.succeed([doneCount("Top weight")]));
  });

  it("refuses a name that is pinned, an unknown field, and more than the most pins", () => {
    expect(
      changedPinnedMetricsOf([topWeight], gymFields, { pin: [topWeight] })
    ).toStrictEqual(
      Result.fail([
        "Top weight is already pinned; to replace it, unpin it in the same call",
      ])
    );
    expect(
      Result.isFailure(
        changedPinnedMetricsOf(undefined, yesOrNoHabitFields, {
          pin: [topWeight],
        })
      )
    ).toBe(true);
    expect(
      changedPinnedMetricsOf([], gymFields, {
        pin: Array.from({ length: maxPinnedMetrics + 1 }, (_, index) =>
          doneCount(`Count ${index}`)
        ),
      })
    ).toStrictEqual(Result.fail(["a Routine has at most 12 pinned Metrics"]));
  });
});
