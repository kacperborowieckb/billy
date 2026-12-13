import { Effect, Exit, Fiber, Option, Schedule } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { burstWaitOf } from "./burst-wait.ts";
import { Inbox } from "./inbox.ts";

const burstPollInterval = "250 millis";

const logWhenStoppedCallFails = Effect.fnUntraced(
  function* logWhenStoppedCallFails<A, E>(
    workName: string,
    call: Fiber.Fiber<A, E>
  ) {
    const exit = yield* Fiber.await(call);
    if (Exit.isFailure(exit)) {
      yield* Effect.logError(
        `A stopped ${workName} call did not record its Usage`,
        exit.cause
      );
    }
  }
);

export const unlessBurstBecomesDue = Effect.fnUntraced(
  function* unlessBurstBecomesDue<A, E, R>(
    behavior: BehaviorConfig,
    workName: string,
    modelCall: Effect.Effect<A, E, R>
  ) {
    const inbox = yield* Inbox;
    const call = yield* Effect.forkDetach(modelCall);
    const burstBecameDue = inbox.burstIsDue(burstWaitOf(behavior)).pipe(
      Effect.repeat({
        schedule: Schedule.spaced(burstPollInterval),
        until: (due) => due,
      }),
      Effect.andThen(
        Effect.forkDetach(logWhenStoppedCallFails(workName, call))
      ),
      Effect.as(Option.none<A>())
    );
    return yield* Effect.raceFirst(
      Fiber.join(call).pipe(Effect.map(Option.some)),
      burstBecameDue
    );
  }
);
