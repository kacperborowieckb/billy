import { DateTime, Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { UsageLedger } from "../model-gateway/usage-ledger.ts";
import { localTimeOf } from "../time/local-time.ts";
import { costLimitWindows, unlimited } from "./cost-limit-setting.ts";
import type { CostLimitWindow, LimitSetting } from "./cost-limit-setting.ts";
import { spanOfOwnerWindow } from "./cost-limit-window.ts";
import { OwnerCostLimits } from "./owner-cost-limits.ts";

type CostLimitBehavior = Pick<
  BehaviorConfig,
  | "defaultTimeZone"
  | "ownerDailyCostLimitUsd"
  | "ownerMonthlyCostLimitUsd"
  | "ownerCostLimitWarningShare"
  | "unknownCostUsdPerMillionInputTokens"
  | "unknownCostUsdPerMillionCachedInputTokens"
  | "unknownCostUsdPerMillionOutputTokens"
  | "unknownCostUsdForCallWithNoTokens"
>;

export interface WindowStatus {
  readonly window: CostLimitWindow;
  readonly limit: number | typeof unlimited;
  readonly source: "default" | "operator";
  readonly spentUsd: number;
  readonly windowStart: string;
  readonly resetsAt: string;
  readonly resetsAtText: string;
  readonly warned: boolean;
}

const zoneNameOf = (timeZone: DateTime.TimeZone) =>
  timeZone._tag === "Offset" && timeZone.offset === 0
    ? "UTC"
    : DateTime.zoneToString(timeZone);

const defaultLimitOf = (window: CostLimitWindow, behavior: CostLimitBehavior) =>
  window === "daily"
    ? behavior.ownerDailyCostLimitUsd
    : behavior.ownerMonthlyCostLimitUsd;

const statusOfWindow = Effect.fnUntraced(function* statusOfWindow(
  window: CostLimitWindow,
  behavior: CostLimitBehavior
) {
  const limits = yield* OwnerCostLimits;
  const ledger = yield* UsageLedger;
  const stored = yield* limits.stored(window);
  const span = yield* spanOfOwnerWindow(window, behavior);
  const windowStart = DateTime.formatIso(span.start);
  return {
    window,
    limit: stored.override ?? defaultLimitOf(window, behavior),
    source: stored.override === undefined ? "default" : "operator",
    spentUsd: yield* ledger.ownerCostSpentUsd(span.start, behavior),
    windowStart,
    resetsAt: DateTime.formatIso(span.resetsAt),
    resetsAtText: `${localTimeOf(span.resetsAt, span.timeZone)} (${zoneNameOf(span.timeZone)})`,
    warned: stored.warnedWindowStart === windowStart,
  } satisfies WindowStatus;
});

export const ownerCostLimitStatus = (behavior: CostLimitBehavior) =>
  Effect.forEach(costLimitWindows, (window) =>
    statusOfWindow(window, behavior)
  );

export const setOwnerCostLimit = Effect.fnUntraced(function* setOwnerCostLimit(
  behavior: CostLimitBehavior,
  window: CostLimitWindow,
  setting: LimitSetting | null
) {
  const limits = yield* OwnerCostLimits;
  yield* limits.set(window, setting ?? undefined);
  return yield* ownerCostLimitStatus(behavior);
});

export const isReached = (status: WindowStatus) =>
  status.limit !== unlimited && status.spentUsd >= status.limit;

export const isWarnable = (status: WindowStatus, warningShare: number) =>
  status.limit !== unlimited &&
  !status.warned &&
  status.spentUsd >= status.limit * warningShare;

export const reachedWindowOf = (statuses: readonly WindowStatus[]) =>
  statuses
    .filter(isReached)
    .toSorted((left, right) => right.resetsAt.localeCompare(left.resetsAt))
    .at(0);
