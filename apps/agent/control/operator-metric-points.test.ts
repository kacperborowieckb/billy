import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  renderDataPoints,
  startOperatorMetricSink,
} from "./operator-metric-points.ts";

describe("startOperatorMetricSink", () => {
  it("collects each data point that is posted to it", async () => {
    const points = await Effect.runPromise(
      Effect.gen(function* collect() {
        const sink = yield* startOperatorMetricSink();
        for (const point of [
          { indexes: ["owner-1"], blobs: ["turn", "replied"], doubles: [12] },
          { blobs: ["reminder"] },
        ]) {
          yield* Effect.promise(() =>
            fetch(sink.url, { method: "POST", body: JSON.stringify(point) })
          );
        }
        return yield* sink.writtenPoints();
      }).pipe(Effect.scoped)
    );

    expect(points).toEqual([
      { indexes: ["owner-1"], blobs: ["turn", "replied"], doubles: [12] },
      { blobs: ["reminder"] },
    ]);
  });
});

describe("renderDataPoints", () => {
  it("names each index, blob, and double by its position", () => {
    expect(
      renderDataPoints([
        { indexes: ["owner-1"], blobs: ["turn", "replied"], doubles: [12, 3] },
      ])
    ).toEqual([
      "Operator metric data points written by the local Worker: 1",
      "Operator metric data point 1: index1 owner-1, blob1 turn, blob2 replied, double1 12, double2 3",
    ]);
  });
});
