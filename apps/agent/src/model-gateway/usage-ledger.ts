import { and, asc, eq, gte, like, ne, sql, sum } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { Context, DateTime, Effect, Layer, Schema } from "effect";

import { OwnerIdSchema } from "../owner-id.ts";
import type { OwnerId } from "../owner-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { modelUsage } from "../personal-agent/storage-schema.ts";
import { usageTasks } from "../personal-agent/storage-values.ts";
import type { ToolCostTask } from "../personal-agent/storage-values.ts";
import type { ModelTask } from "./model-provider.ts";
import { isScheduledTaskUsage } from "./scheduled-task-usage.ts";
import { costUsdOfUsage, isSelfStartedUsage } from "./self-started-usage.ts";
import type { UnknownCostPrices } from "./self-started-usage.ts";

export type { UnknownCostPrices } from "./self-started-usage.ts";

export interface Usage {
  readonly inputTokens: number | undefined;
  readonly outputTokens: number | undefined;
  readonly cachedInputTokens: number | undefined;
  readonly costUsd: number | undefined;
}

const sumDefined = (values: readonly (number | undefined)[]) => {
  const defined = values.filter((value) => value !== undefined);
  return defined.length === 0
    ? undefined
    : defined.reduce((total, value) => total + value, 0);
};

const sumOrUnknown = (values: readonly (number | undefined)[]) =>
  values.includes(undefined) ? undefined : sumDefined(values);

export const sumUsage = (usages: readonly Usage[]): Usage => ({
  inputTokens: sumDefined(usages.map((usage) => usage.inputTokens)),
  outputTokens: sumDefined(usages.map((usage) => usage.outputTokens)),
  cachedInputTokens: sumDefined(usages.map((usage) => usage.cachedInputTokens)),
  costUsd: sumOrUnknown(usages.map((usage) => usage.costUsd)),
});

export const UsageRecordSchema = Schema.Struct({
  ownerId: OwnerIdSchema,
  task: Schema.Literals(usageTasks),
  modelId: Schema.NullOr(Schema.String),
  inputTokens: Schema.NullOr(Schema.Number),
  outputTokens: Schema.NullOr(Schema.Number),
  cachedInputTokens: Schema.NullOr(Schema.Number),
  costUsd: Schema.NullOr(Schema.Number),
});

export type UsageRecord = typeof UsageRecordSchema.Type;

const nanoUsdPerUsd = 1_000_000_000;

const roundedToNanoUsd = (usd: number) =>
  Math.round(usd * nanoUsdPerUsd) / nanoUsdPerUsd;

export interface UsageSource {
  readonly task: ModelTask;
  readonly eventId?: string | undefined;
}

export interface ToolCost {
  readonly task: ToolCostTask;
  readonly eventId: string | null;
  readonly costUsd: number;
}

export type RecordToolCost = (cost: ToolCost) => Effect.Effect<void>;

const toUsageRecord = (row: typeof modelUsage.$inferSelect): UsageRecord => ({
  ownerId: row.ownerId,
  task: row.task,
  modelId: row.modelId,
  inputTokens: row.inputTokens,
  outputTokens: row.outputTokens,
  cachedInputTokens: row.cachedInputTokens,
  costUsd: row.costUsd,
});

const makeUsageLedger = (ownerId: OwnerId) =>
  Effect.gen(function* makeUsageLedgerEffect() {
    const { database } = yield* AgentStorage;

    const record = Effect.fnUntraced(function* record(
      { task, eventId }: UsageSource,
      modelId: string,
      usage: Usage
    ) {
      yield* database.insert(modelUsage).values({
        ownerId,
        recordedAt: DateTime.formatIso(yield* DateTime.now),
        task,
        eventId: eventId ?? null,
        modelId,
        inputTokens: usage.inputTokens ?? null,
        outputTokens: usage.outputTokens ?? null,
        cachedInputTokens: usage.cachedInputTokens ?? null,
        costUsd: usage.costUsd ?? null,
      });
    });

    const recordToolCost = Effect.fnUntraced(function* recordToolCost({
      task,
      eventId,
      costUsd,
    }: ToolCost) {
      yield* database.insert(modelUsage).values({
        ownerId,
        recordedAt: DateTime.formatIso(yield* DateTime.now),
        task,
        eventId,
        modelId: null,
        inputTokens: null,
        outputTokens: null,
        cachedInputTokens: null,
        costUsd,
      });
    });

    const addToolCost = Effect.fnUntraced(function* addToolCost(
      cost: ToolCost & { readonly eventId: string }
    ) {
      const added = yield* database
        .update(modelUsage)
        .set({
          costUsd: sql`coalesce(${modelUsage.costUsd}, 0) + ${cost.costUsd}`,
        })
        .where(
          and(
            eq(modelUsage.ownerId, ownerId),
            eq(modelUsage.task, cost.task),
            eq(modelUsage.eventId, cost.eventId)
          )
        )
        .returning({ sequence: modelUsage.sequence });
      if (added.length === 0) {
        yield* recordToolCost(cost);
      }
    });

    const tokensSpent = (task: ModelTask, since: DateTime.Utc) =>
      database
        .select({
          input: sum(modelUsage.inputTokens),
          output: sum(modelUsage.outputTokens),
        })
        .from(modelUsage)
        .where(
          and(
            eq(modelUsage.ownerId, ownerId),
            eq(modelUsage.task, task),
            gte(modelUsage.recordedAt, DateTime.formatIso(since))
          )
        )
        .pipe(
          Effect.map(
            ([row]) => Number(row?.input ?? 0) + Number(row?.output ?? 0)
          )
        );

    const costSpentWhere = (
      taskFilter: SQL | undefined,
      since: DateTime.Utc | undefined,
      prices: UnknownCostPrices
    ) =>
      database
        .select({
          spent: sum(costUsdOfUsage(prices)),
        })
        .from(modelUsage)
        .where(
          and(
            eq(modelUsage.ownerId, ownerId),
            taskFilter,
            since === undefined
              ? undefined
              : gte(modelUsage.recordedAt, DateTime.formatIso(since))
          )
        )
        .pipe(Effect.map(([row]) => roundedToNanoUsd(Number(row?.spent ?? 0))));

    const scheduledTaskCostSpentUsd = (
      since: DateTime.Utc,
      prices: UnknownCostPrices
    ) => costSpentWhere(isScheduledTaskUsage(database), since, prices);

    const selfStartedCostSpentUsd = (
      since: DateTime.Utc,
      prices: UnknownCostPrices
    ) => costSpentWhere(isSelfStartedUsage(database), since, prices);

    const ownerCostSpentUsd = (
      since: DateTime.Utc,
      prices: UnknownCostPrices
    ) => costSpentWhere(ne(modelUsage.task, "eval_judge"), since, prices);

    const eventPrefixCostUsd = (
      eventIdPrefix: string,
      prices: UnknownCostPrices
    ) =>
      costSpentWhere(
        like(modelUsage.eventId, `${eventIdPrefix}%`),
        undefined,
        prices
      );

    const read = database
      .select()
      .from(modelUsage)
      .orderBy(asc(modelUsage.sequence))
      .pipe(Effect.map((rows) => rows.map(toUsageRecord)));

    return {
      record,
      recordToolCost,
      addToolCost,
      read,
      tokensSpent,
      scheduledTaskCostSpentUsd,
      selfStartedCostSpentUsd,
      ownerCostSpentUsd,
      eventPrefixCostUsd,
    };
  });

export class UsageLedger extends Context.Service<
  UsageLedger,
  Effect.Success<ReturnType<typeof makeUsageLedger>>
>()("UsageLedger") {
  static readonly layer = (ownerId: OwnerId) =>
    Layer.effect(UsageLedger, makeUsageLedger(ownerId));
}
