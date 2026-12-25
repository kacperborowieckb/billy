import { Effect } from "effect";

import { BillyPages } from "./billy-pages.ts";

export const pageMessageWaits = Effect.fnUntraced(function* pageMessageWaits(
  eventId: string
) {
  const pages = yield* BillyPages;
  const cards = yield* pages.cardRequestsOf(eventId);
  return cards.length > 0 || (yield* pages.copiesMadeIn(eventId)).length > 0;
});
