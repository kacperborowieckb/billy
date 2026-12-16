import { Effect, Option } from "effect";

import {
  helpIdOfStartWatchOfferId,
  watchStopOfferOf,
} from "../channels/undo-offer.ts";
import type { InboxEvent } from "../personal-agent/inbox.ts";
import { GoalHelps } from "../quiet-look/goal-helps.ts";
import { Triggers } from "./triggers.ts";

const triggerIdOfFire = (fireId: string) =>
  Triggers.pipe(
    Effect.flatMap((triggers) => triggers.fireById(fireId)),
    Effect.map(Option.map(({ triggerId }) => triggerId))
  );

const triggerIdStartedBy = Effect.fnUntraced(function* triggerIdStartedBy(
  offerId: string
) {
  const helpId = helpIdOfStartWatchOfferId(offerId);
  if (Option.isNone(helpId)) {
    return Option.none<string>();
  }
  const help = yield* (yield* GoalHelps).byId(helpId.value);
  return Option.flatMapNullishOr(help, ({ triggerId }) => triggerId);
});

export const watchStopOffersOf = Effect.fnUntraced(function* watchStopOffersOf(
  event: InboxEvent
) {
  switch (event._tag) {
    case "TriggerFired": {
      return Option.toArray(yield* triggerIdOfFire(event.fireId)).map(
        watchStopOfferOf
      );
    }
    case "UndoPressed": {
      return Option.toArray(yield* triggerIdStartedBy(event.receiptItemId)).map(
        watchStopOfferOf
      );
    }
    default: {
      return [];
    }
  }
});
