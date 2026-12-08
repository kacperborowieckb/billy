import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { burstWaitOf } from "./burst-wait.ts";
import { Inbox } from "./inbox.ts";

export const dueTurnWork = (behavior: BehaviorConfig) =>
  Inbox.pipe(
    Effect.flatMap((inbox) =>
      Effect.all({
        dueBurstChannels: inbox.dueBurstChannels(burstWaitOf(behavior)),
        otherEventIsPending: inbox.pending.pipe(
          Effect.map((events) =>
            events.some((event) => event._tag !== "OwnerMessage")
          )
        ),
      })
    )
  );
