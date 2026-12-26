import { Effect, Layer } from "effect";

import {
  noWebSearch,
  WebSearch,
  webSearchOff,
} from "../src/web-search/web-search.ts";
import type {
  WebSearchResult,
  WebSearchSettingSchema,
} from "../src/web-search/web-search.ts";
import {
  clinicListPageUrl,
  flatListPageUrl,
  flatsInDebniki,
  flatsInZablocie,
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

const clinicResults: readonly WebSearchResult[] = [
  {
    url: clinicListPageUrl,
    title: "Dermatologists in Kraków",
    description:
      "124 dermatologists in Kraków with reviews, addresses, and online booking.",
  },
  {
    url: "https://skin.example/krakow",
    title: "Skin clinic at Karmelicka",
    description: "Visits with a dermatologist on weekdays. Call 12 345 67 89.",
  },
];

const flatResults: readonly WebSearchResult[] = [
  {
    url: flatListPageUrl,
    title: "Flats to rent in Kraków",
    description: "2-room flats to rent in Kraków from 1900 zł a month.",
  },
  {
    url: "https://homes.example/krakow",
    title: "Rents in Kraków this winter",
    description: "The average rent of a 2-room flat is 2900 zł.",
  },
];

const flatOfferResults = (
  flats: typeof flatsInZablocie
): readonly WebSearchResult[] =>
  flats.map(({ url, street }) => ({
    url,
    title: `Flat to rent, ${street}, Kraków`,
    description: "Rent, fees, area, and floor of the flat are on its page.",
  }));

const resultsFor = (query: string) => {
  const words = query.toLowerCase();
  if (words.includes("lumo")) {
    return vacuumResults;
  }
  if (words.includes("pottery")) {
    return potteryResults;
  }
  if (/zab[łl]oci|przemys[łl]ow|romanowicz|[śs]lusarsk/u.test(words)) {
    return flatOfferResults(flatsInZablocie);
  }
  if (/d[ęe]bni|barsk|madali[ńn]sk/u.test(words)) {
    return flatOfferResults(flatsInDebniki);
  }
  if (/dermatolog|clinic|lekarz/u.test(words)) {
    return clinicResults;
  }
  if (/\b(?:flat|rent)|mieszkan|otodom/u.test(words)) {
    return flatResults;
  }
  return words.includes("swim") ? swimClubResults : ferryResults;
};

export const evalWebSearch = (setting: typeof WebSearchSettingSchema.Type) =>
  setting === webSearchOff
    ? noWebSearch
    : Layer.succeed(WebSearch, {
        isOn: true,
        provider: setting,
        search: ({ query, limit }) =>
          Effect.succeed(resultsFor(query).slice(0, limit)),
      });
