import { Effect } from "effect";

import { jobTurnEventIdPrefixOf } from "../background-job/job-turn-event-id.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import type { GoalJobMoney } from "./goal-job-money.ts";
import { mostExpensiveDryRunUsd } from "./goal-job-reads.ts";
import {
  outputTokensKeptForFinish,
  outputTokensKeptForWatch,
} from "./goal-job-values.ts";

export const moneyOfGoalJob = Effect.fnUntraced(function* moneyOfGoalJob(
  behavior: BehaviorConfig,
  jobId: string,
  { offersWatch }: { readonly offersWatch: boolean }
) {
  const ledger = yield* UsageLedger;
  const prices = (yield* ModelGateway).pricesOf("goal_job");
  const limitUsd =
    behavior.goalJobCostCapUsd -
    (offersWatch ? mostExpensiveDryRunUsd(behavior) : 0);
  const outputTokensKept =
    outputTokensKeptForFinish + (offersWatch ? outputTokensKeptForWatch : 0);
  return ledger
    .eventPrefixCostUsd(jobTurnEventIdPrefixOf(jobId), behavior)
    .pipe(
      Effect.orDie,
      Effect.map((spentUsd): GoalJobMoney => ({
        limitUsd,
        spentUsd,
        prices,
        outputTokensKept,
      }))
    );
});
