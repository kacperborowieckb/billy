import { Effect, Option } from "effect";

import { Journal } from "../journal/journal.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import type { Receipt } from "./receipt.ts";

export const recordReceiptMetrics = Effect.fnUntraced(
  function* recordReceiptMetrics(
    eventId: string,
    receipt: Option.Option<Receipt>
  ) {
    if (Option.isNone(receipt)) {
      return;
    }
    const { ownerId } = yield* Journal;
    const metrics = yield* OperatorMetrics;
    yield* Effect.forEach(
      receipt.value.items,
      (item) =>
        metrics.record({
          kind: "receipt_item",
          ownerId,
          eventId,
          result: item.case,
          toolName: item.toolName,
          connection: item.connection,
        }),
      { discard: true }
    );
  }
);
