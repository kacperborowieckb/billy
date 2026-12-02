import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import { startOfOwnerDay } from "../time/start-of-owner-day.ts";

export const tokensSpentToday = Effect.fnUntraced(function* tokensSpentToday(
  task: "auto_review",
  behavior: Pick<BehaviorConfig, "defaultTimeZone">
) {
  const ledger = yield* UsageLedger;
  return yield* ledger.tokensSpent(task, yield* startOfOwnerDay(behavior));
});

export const costSpentTodayUsd = Effect.fnUntraced(function* costSpentTodayUsd(
  task: "scheduled_task" | "proactive",
  behavior: Pick<
    BehaviorConfig,
    | "defaultTimeZone"
    | "unknownCostUsdPerMillionInputTokens"
    | "unknownCostUsdPerMillionCachedInputTokens"
    | "unknownCostUsdPerMillionOutputTokens"
    | "unknownCostUsdForCallWithNoTokens"
  >
) {
  const ledger = yield* UsageLedger;
  return yield* ledger.costSpentUsd(
    task,
    yield* startOfOwnerDay(behavior),
    behavior
  );
});

export const scheduledTaskCostSpentTodayUsd = (
  behavior: Parameters<typeof costSpentTodayUsd>[1]
) => costSpentTodayUsd("scheduled_task", behavior);
