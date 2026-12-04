import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ownerTimeZone } from "../time/owner-current-time.ts";
import type { CostLimitWindow } from "./cost-limit-setting.ts";

export interface WindowSpan {
  readonly start: DateTime.Utc;
  readonly resetsAt: DateTime.Utc;
}

const unitOf = { daily: "day", monthly: "month" } as const;

const addedOf = {
  daily: { days: 1 },
  monthly: { months: 1 },
} as const;

export const spanOfWindow = (
  window: CostLimitWindow,
  now: DateTime.Utc,
  timeZone: DateTime.TimeZone
): WindowSpan => {
  const start = DateTime.startOf(
    DateTime.setZone(now, timeZone),
    unitOf[window]
  );
  return {
    start: DateTime.toUtc(start),
    resetsAt: DateTime.toUtc(
      DateTime.startOf(DateTime.add(start, addedOf[window]), unitOf[window])
    ),
  };
};

export const spanOfOwnerWindow = Effect.fnUntraced(function* spanOfOwnerWindow(
  window: CostLimitWindow,
  behavior: Pick<BehaviorConfig, "defaultTimeZone">
) {
  const now = yield* DateTime.now;
  const timeZone = (yield* ownerTimeZone(behavior)).pipe(
    Option.getOrElse(() => DateTime.zoneMakeOffset(0))
  );
  return { ...spanOfWindow(window, now, timeZone), timeZone };
});
