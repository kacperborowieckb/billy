import { Effect } from "effect";

import { Schedules } from "../schedule/schedules.ts";
import { Triggers } from "./triggers.ts";

export const forgetTrigger = Effect.fnUntraced(function* forgetTrigger(
  triggerId: string
) {
  const triggers = yield* Triggers;
  yield* triggers.forget([triggerId]);
  yield* (yield* Schedules).rearmWithoutFailing;
});

export const forgetEveryTrigger = Effect.gen(
  function* forgetEveryTriggerEffect() {
    const triggers = yield* Triggers;
    yield* triggers.forget(yield* triggers.allIds);
    yield* (yield* Schedules).rearmWithoutFailing;
  }
);
