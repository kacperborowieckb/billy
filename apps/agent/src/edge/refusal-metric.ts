import { Clock, Effect } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import type { OperatorMetric } from "../tracing/operator-metrics.ts";

export type RefusalResult = Extract<
  OperatorMetric,
  { kind: "refused" }
>["result"];

export const recordRefusal = (
  result: RefusalResult,
  ownerId: OwnerId | undefined,
  startedAt: number
) =>
  Effect.gen(function* recordRefusalEffect() {
    const metrics = yield* OperatorMetrics;
    const now = yield* Clock.currentTimeMillis;
    yield* metrics.record({
      kind: "refused",
      ownerId,
      result,
      latencyMillis: now - startedAt,
    });
  });
