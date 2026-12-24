import { DateTime, Effect, Option } from "effect";

import { localPeriodOf, loggedPeriodOf } from "./routine-period.ts";

export const routineTodayOf = Effect.fnUntraced(function* routineTodayOf(
  ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone.Named>>
) {
  const now = yield* DateTime.now;
  return Option.match(yield* ownerTimeZone, {
    onNone: () => localPeriodOf(now, DateTime.zoneMakeOffset(0)),
    onSome: (timeZone) => loggedPeriodOf(now, timeZone),
  });
});
