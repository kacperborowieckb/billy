import { eq } from "drizzle-orm";
import { Context, DateTime, Effect, Layer } from "effect";

import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { ownerCostLimits } from "./cost-limit-schema.ts";
import type { CostLimitWindow, LimitSetting } from "./cost-limit-setting.ts";
import { unlimited } from "./cost-limit-setting.ts";

export interface StoredCostLimit {
  readonly override: LimitSetting | undefined;
  readonly warnedWindowStart: string | undefined;
}

const noStoredLimit: StoredCostLimit = {
  override: undefined,
  warnedWindowStart: undefined,
};

const overrideOf = (
  row: typeof ownerCostLimits.$inferSelect
): LimitSetting | undefined => {
  if (row.unlimited) {
    return unlimited;
  }
  return row.limitUsd ?? undefined;
};

const makeOwnerCostLimits = Effect.gen(function* makeOwnerCostLimitsEffect() {
  const { database } = yield* AgentStorage;

  const stored = Effect.fnUntraced(function* stored(window: CostLimitWindow) {
    const [row] = yield* database
      .select()
      .from(ownerCostLimits)
      .where(eq(ownerCostLimits.window, window));
    return row === undefined
      ? noStoredLimit
      : {
          override: overrideOf(row),
          warnedWindowStart: row.warnedWindowStart ?? undefined,
        };
  });

  const write = Effect.fnUntraced(function* write(
    window: CostLimitWindow,
    changes: Partial<typeof ownerCostLimits.$inferInsert>
  ) {
    const changedAt = DateTime.formatIso(yield* DateTime.now);
    yield* database
      .insert(ownerCostLimits)
      .values({ window, changedAt, ...changes })
      .onConflictDoUpdate({
        target: ownerCostLimits.window,
        set: { changedAt, ...changes },
      });
  });

  const set = (window: CostLimitWindow, setting: LimitSetting | undefined) =>
    write(window, {
      unlimited: setting === unlimited,
      limitUsd: typeof setting === "number" ? setting : null,
    });

  const markWarned = (window: CostLimitWindow, windowStart: string) =>
    write(window, { warnedWindowStart: windowStart });

  return { stored, set, markWarned };
});

export class OwnerCostLimits extends Context.Service<
  OwnerCostLimits,
  Effect.Success<typeof makeOwnerCostLimits>
>()("OwnerCostLimits") {
  static readonly layer = Layer.effect(OwnerCostLimits, makeOwnerCostLimits);
}
