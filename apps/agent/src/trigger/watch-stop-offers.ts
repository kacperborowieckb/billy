import { Effect, Option } from "effect";

import { watchStopOfferOf } from "../channels/undo-offer.ts";
import type { InboxEvent } from "../personal-agent/inbox.ts";
import { Triggers } from "./triggers.ts";

export const watchStopOffersOf = Effect.fnUntraced(function* watchStopOffersOf(
  event: InboxEvent
) {
  if (event._tag !== "TriggerFired") {
    return [];
  }
  const fire = yield* (yield* Triggers).fireById(event.fireId);
  return Option.toArray(fire).map(({ triggerId }) =>
    watchStopOfferOf(triggerId)
  );
});
