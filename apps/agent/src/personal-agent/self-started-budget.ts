import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import { startOfOwnerDay } from "../time/start-of-owner-day.ts";

export type SelfStartedBudgetBehavior = Pick<
  BehaviorConfig,
  | "defaultTimeZone"
  | "selfStartedDailyCostBudgetUsd"
  | "unknownCostUsdPerMillionInputTokens"
  | "unknownCostUsdPerMillionCachedInputTokens"
  | "unknownCostUsdPerMillionOutputTokens"
  | "unknownCostUsdForCallWithNoTokens"
>;

export interface SelfStartedBudget {
  readonly budgetUsd: number;
  readonly spentUsd: number;
  readonly isReached: boolean;
}

export const selfStartedBudgetToday = Effect.fnUntraced(
  function* selfStartedBudgetToday(behavior: SelfStartedBudgetBehavior) {
    const ledger = yield* UsageLedger;
    const budgetUsd = behavior.selfStartedDailyCostBudgetUsd;
    const spentUsd = yield* ledger.selfStartedCostSpentUsd(
      yield* startOfOwnerDay(behavior),
      behavior
    );
    return {
      budgetUsd,
      spentUsd,
      isReached: spentUsd >= budgetUsd,
    } satisfies SelfStartedBudget;
  }
);
