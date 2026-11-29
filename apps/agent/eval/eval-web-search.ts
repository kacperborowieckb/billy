import { Effect, Layer } from "effect";

import type { WebSearchProvider } from "../src/personal-agent/storage-values.ts";
import { WebSearch } from "../src/web-search/web-search.ts";

const fixedResults = [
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

export const evalWebSearch = (provider: WebSearchProvider) =>
  Layer.succeed(WebSearch, {
    provider,
    search: ({ limit }) => Effect.succeed(fixedResults.slice(0, limit)),
  });
