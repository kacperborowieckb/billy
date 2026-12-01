import { DateTime, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { ownerTimeZone } from "./owner-current-time.ts";
import { startOfLocalDay } from "./start-of-local-day.ts";

export const startOfOwnerDay = Effect.fnUntraced(function* startOfOwnerDay(
  behavior: Pick<BehaviorConfig, "defaultTimeZone">
) {
  const now = yield* DateTime.now;
  const timeZone = (yield* ownerTimeZone(behavior)).pipe(
    Option.getOrElse(() => DateTime.zoneMakeOffset(0))
  );
  return startOfLocalDay(now, timeZone);
});
