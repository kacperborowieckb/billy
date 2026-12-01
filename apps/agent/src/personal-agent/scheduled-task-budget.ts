import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import { startOfOwnerDay } from "../time/start-of-owner-day.ts";

export const tokensSpentToday = Effect.fnUntraced(function* tokensSpentToday(
  task: "scheduled_task" | "proactive" | "auto_review",
  behavior: Pick<BehaviorConfig, "defaultTimeZone">
) {
  const ledger = yield* UsageLedger;
  return yield* ledger.tokensSpent(task, yield* startOfOwnerDay(behavior));
});

export const scheduledTaskTokensSpentToday = (
  behavior: Pick<BehaviorConfig, "defaultTimeZone">
) => tokensSpentToday("scheduled_task", behavior);
