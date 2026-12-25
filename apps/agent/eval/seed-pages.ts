import { Effect } from "effect";

import { BillyPages } from "../src/billy-page/billy-pages.ts";
import type { SeedPage } from "./eval-contract.ts";

const seedPageEventId = "eval-seed-pages";

const seedPage = Effect.fnUntraced(function* seedPage({ name }: SeedPage) {
  const pages = yield* BillyPages;
  yield* pages.store({
    name,
    locale: "en-GB",
    layout: `<h1>${name}</h1>`,
    sources: [],
    trustLevel: "owner",
    readUntrustedFileText: false,
    values: [],
    sourceEventId: seedPageEventId,
    cardEventId: seedPageEventId,
  });
});

export const seedPages = (pages: readonly SeedPage[]) =>
  Effect.forEach(pages, seedPage, { discard: true });
