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
        metrics
          .record({
            kind: "receipt_item",
            ownerId,
            eventId,
            result: item.case,
            tool: item.meteredTool,
            connection: item.connection,
          })
          .pipe(
            Effect.andThen(
              item.case === "undone"
                ? metrics.record({
                    kind: "undo",
                    ownerId,
                    eventId,
                    result: "undone",
                    tool: item.undoneTool,
                    connection: item.connection,
                  })
                : Effect.void
            )
          ),
      { discard: true }
    );
  }
);
