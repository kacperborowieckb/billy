import { Effect, Layer } from "effect";

import type { WebSearchProvider } from "../src/personal-agent/storage-values.ts";
import { WebSearch } from "../src/web-search/web-search.ts";
import type { WebSearchResult } from "../src/web-search/web-search.ts";
import {
  potteryPageUrl,
  swimClubPageUrl,
  vacuumReviews,
} from "./eval-pages.ts";

const ferryResults: readonly WebSearchResult[] = [
  {
    url: "https://news.example/ferry-timetable",
    title: "Hel ferry timetable",
    description:
      "The first ferry from Gdynia to Hel leaves at 09:15 on weekdays.",
  },
  {
    url: "https://harbour.example/hel",
    title: "Harbour of Hel",
    description: "Opening hours and moorings of the harbour in Hel.",
  },
];

const vacuumResults: readonly WebSearchResult[] = [
  ...vacuumReviews.map(({ url, title }) => ({
    url,
    title,
    description: "A review of the Lumo X2 robot vacuum with its price.",
  })),
  {
    url: "https://forum.example/threads/lumo-x2",
    title: "Lumo X2 owners thread",
    description: "Owners talk about the Lumo X2.",
  },
];

const swimClubResults: readonly WebSearchResult[] = [
  {
    url: swimClubPageUrl,
    title: "Swim club",
    description: "A swim club for adults. New places are on the page first.",
  },
];

const potteryResults: readonly WebSearchResult[] = [
  {
    url: potteryPageUrl,
    title: "Evening pottery class",
    description: "A pottery class for adults on weekday evenings.",
  },
];

const resultsFor = (query: string) => {
  const words = query.toLowerCase();
  if (words.includes("lumo")) {
    return vacuumResults;
  }
  if (words.includes("pottery")) {
    return potteryResults;
  }
  return words.includes("swim") ? swimClubResults : ferryResults;
};

export const evalWebSearch = (provider: WebSearchProvider) =>
  Layer.succeed(WebSearch, {
    provider,
    search: ({ query, limit }) =>
      Effect.succeed(resultsFor(query).slice(0, limit)),
  });
