import { Effect, Layer } from "effect";

import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import type { Usage } from "../model-gateway/usage-ledger.ts";

export const onlyModelUsageOutsideTheAgent =
  "Outside the Personal Agent, a Background Job only records the Usage of its model calls";

const notOutsideTheAgent = Effect.die(onlyModelUsageOutsideTheAgent);

export const remoteUsageLedger = (
  record: (modelId: string, usage: Usage) => PromiseLike<void>
) =>
  Layer.succeed(UsageLedger, {
    record: (_source, modelId, usage) =>
      Effect.promise(() => Promise.resolve(record(modelId, usage))),
    recordToolCost: () => notOutsideTheAgent,
    addToolCost: () => notOutsideTheAgent,
    read: notOutsideTheAgent,
    tokensSpent: () => notOutsideTheAgent,
    scheduledTaskCostSpentUsd: () => notOutsideTheAgent,
    selfStartedCostSpentUsd: () => notOutsideTheAgent,
    ownerCostSpentUsd: () => notOutsideTheAgent,
    eventPrefixCostUsd: () => notOutsideTheAgent,
  });
