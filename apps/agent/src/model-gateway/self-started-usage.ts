import { and, asc, eq, exists, gte, inArray, lt, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { DateTime, Effect } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { modelUsage } from "../personal-agent/storage-schema.ts";
import { selfStartedTasks } from "../personal-agent/storage-values.ts";
import { isUsageOfJobFrom } from "./usage-of-jobs.ts";

export interface UnknownCostPrices {
  readonly unknownCostUsdPerMillionInputTokens: number;
  readonly unknownCostUsdPerMillionCachedInputTokens: number;
  readonly unknownCostUsdPerMillionOutputTokens: number;
  readonly unknownCostUsdForCallWithNoTokens: number;
}

export interface UsagePeriod {
  readonly from: DateTime.Utc;
  readonly before: DateTime.Utc;
}

const usageOfSameEvent = alias(modelUsage, "usage_of_same_event");

export const costUsdOfUsage = ({
  unknownCostUsdPerMillionInputTokens,
  unknownCostUsdPerMillionCachedInputTokens,
  unknownCostUsdPerMillionOutputTokens,
  unknownCostUsdForCallWithNoTokens,
}: UnknownCostPrices) =>
  sql<number>`coalesce(${modelUsage.costUsd}, case when coalesce(${modelUsage.inputTokens}, 0) + coalesce(${modelUsage.outputTokens}, 0) = 0 then ${unknownCostUsdForCallWithNoTokens} else ((coalesce(${modelUsage.inputTokens}, 0) - coalesce(${modelUsage.cachedInputTokens}, 0)) * ${unknownCostUsdPerMillionInputTokens} + coalesce(${modelUsage.cachedInputTokens}, 0) * ${unknownCostUsdPerMillionCachedInputTokens} + coalesce(${modelUsage.outputTokens}, 0) * ${unknownCostUsdPerMillionOutputTokens}) / 1000000.0 end)`;

export const isSelfStartedUsage = (
  database: AgentStorage["Service"]["database"]
) =>
  or(
    inArray(modelUsage.task, selfStartedTasks),
    isUsageOfJobFrom(database, "goal_plan"),
    exists(
      database
        .select({ found: sql`1` })
        .from(usageOfSameEvent)
        .where(
          and(
            eq(usageOfSameEvent.eventId, modelUsage.eventId),
            inArray(usageOfSameEvent.task, selfStartedTasks)
          )
        )
    )
  );

export const selfStartedUsageIn = Effect.fnUntraced(
  function* selfStartedUsageIn(
    { from, before }: UsagePeriod,
    prices: UnknownCostPrices
  ) {
    const { database } = yield* AgentStorage;
    return yield* database
      .select({
        recordedAt: modelUsage.recordedAt,
        task: modelUsage.task,
        eventId: modelUsage.eventId,
        modelId: modelUsage.modelId,
        inputTokens: modelUsage.inputTokens,
        cachedInputTokens: modelUsage.cachedInputTokens,
        outputTokens: modelUsage.outputTokens,
        costUsd: costUsdOfUsage(prices),
      })
      .from(modelUsage)
      .where(
        and(
          isSelfStartedUsage(database),
          gte(modelUsage.recordedAt, DateTime.formatIso(from)),
          lt(modelUsage.recordedAt, DateTime.formatIso(before))
        )
      )
      .orderBy(asc(modelUsage.sequence));
  }
);
