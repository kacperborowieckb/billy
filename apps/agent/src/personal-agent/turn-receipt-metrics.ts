import { Effect } from "effect";

import { recordReceiptMetrics } from "../receipt/receipt-metrics.ts";
import { TurnProgress } from "./turn-progress.ts";

export const recordMetricsOfTurnReceipt = (eventId: string) =>
  TurnProgress.pipe(
    Effect.flatMap((progress) => progress.receiptFor(eventId)),
    Effect.flatMap((receipt) => recordReceiptMetrics(eventId, receipt))
  );
