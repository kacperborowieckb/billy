import type {
  SeedChat,
  SeedChatOwnCall,
  SeedChatToolCall,
  SeedChatTurn,
} from "../../eval/eval-contract.ts";
import { flatsInDebniki, flatsInZablocie } from "../../eval/eval-pages.ts";
import { billyPagesToolName } from "../../src/billy-page/billy-page-values.ts";
import { loadToolsToolName } from "../../src/deferred-tools/load-tools-names.ts";
import { readPageToolName } from "../../src/page-read/page-read-names.ts";
import { searchWebToolName } from "../../src/web-search/web-search-names.ts";

const searched = (query: string, url: string): SeedChatToolCall => ({
  tool: searchWebToolName,
  input: { query },
  outsideText: `${query}: ${url}`,
});

const readPage = (url: string): SeedChatToolCall => ({
  tool: readPageToolName,
  input: { url },
  outsideText: `The text of the page ${url}`,
});

const chatSummary = [
  "The Owner lives in Kraków and works in software. They like short answers.",
  "The Owner asked about restaurants, films, a bike service, flights to Lisbon, and running shoes. Billy answered each from a web search with links.",
  "Billy told the Owner that it cannot see live calendars or book tables, so they must call or open the site.",
].join("\n");

const webAnswerTurns: readonly SeedChatTurn[] = [
  {
    ownerText: "what's a good ramen place in kazimierz",
    toolCalls: [
      searched("best ramen Kazimierz Kraków", "https://food.example/ramen"),
    ],
    reply:
      "ramen people on józefa, the broth has a fan club, https://food.example/ramen",
  },
  {
    ownerText: "when does the new dune come out in poland",
    toolCalls: [
      searched("Dune premiere Poland", "https://film.example/dune-premiera"),
    ],
    reply:
      "18 december, so you missed opening night, https://film.example/dune-premiera",
  },
  {
    ownerText: "how much is a basic bike service in krakow",
    toolCalls: [
      searched("bike service price Kraków", "https://bikes.example/cennik"),
      readPage("https://bikes.example/cennik"),
    ],
    reply:
      "about 180 zł for the basic one, your chain will thank you, https://bikes.example/cennik",
  },
  {
    ownerText: "is there a free table for 4 at ramen people tonight",
    toolCalls: [
      searched("Ramen People Kraków reservation", "https://food.example/ramen"),
    ],
    reply:
      "i can't see live tables, so call them, 12 345 67 89, or just show up hungry before 18, https://food.example/ramen",
  },
  {
    ownerText: "which airlines fly krakow lisbon direct",
    toolCalls: [
      searched(
        "Kraków Lisbon direct flights",
        "https://flights.example/krk-lis"
      ),
    ],
    reply: "ryanair, a few times a week, https://flights.example/krk-lis",
  },
  {
    ownerText: "and the cheapest one in february?",
    toolCalls: [
      searched(
        "cheapest flight Kraków Lisbon February",
        "https://flights.example/krk-lis"
      ),
    ],
    reply:
      "can't see live fares, pages say from about 160 zł, check ryanair before you dam up the budget, https://flights.example/krk-lis",
  },
  {
    ownerText: "good physio near rondo mogilskie?",
    toolCalls: [
      searched(
        "physiotherapist Rondo Mogilskie Kraków",
        "https://physio.example/krakow"
      ),
    ],
    reply:
      "fizjo mogilska looks solid, 4.9 from 200 reviews, i can't see their calendar so call first, https://physio.example/krakow",
  },
  {
    ownerText: "are the asics novablast 5 good for a half marathon",
    toolCalls: [
      searched(
        "Asics Novablast 5 half marathon review",
        "https://shoes.example/novablast-5"
      ),
      readPage("https://shoes.example/novablast-5"),
    ],
    reply:
      "yep, soft and light enough for 21k, the legs are still your problem, https://shoes.example/novablast-5",
  },
  {
    ownerText: "what's open on christmas eve in krakow for groceries",
    toolCalls: [
      searched(
        "shops open Christmas Eve Kraków",
        "https://news.example/wigilia-sklepy"
      ),
    ],
    reply:
      "żabka mostly, the big ones are shut all day, https://news.example/wigilia-sklepy",
  },
];

const siteAnswerTurns: readonly SeedChatTurn[] = [
  {
    ownerText: "find me a dermatologist in krakow with a free slot this week",
    toolCalls: [
      searched(
        "dermatolog Kraków wolne terminy",
        "https://www.znanylekarz.pl/dermatolog/krakow"
      ),
      readPage("https://www.znanylekarz.pl/dermatolog/krakow"),
    ],
    reply:
      "i can't see live calendars, so nothing here is confirmed. try dr Anna Nowak at Dermed, Karmelicka 12, or Skin Clinic on Długa, call first, https://www.znanylekarz.pl/dermatolog/krakow",
  },
  {
    ownerText: "any flats for rent under 3000 in podgórze? check otodom",
    toolCalls: [
      searched(
        "mieszkanie wynajem Podgórze do 3000 otodom",
        "https://www.otodom.pl/pl/wyniki/wynajem/mieszkanie/malopolskie/krakow"
      ),
      readPage(
        "https://www.otodom.pl/pl/wyniki/wynajem/mieszkanie/malopolskie/krakow"
      ),
    ],
    reply:
      "a few from the page, 2 rooms on Kalwaryjska 2700, studio on Limanowskiego 2300, listings move fast so open it yourself, https://www.otodom.pl/pl/wyniki/wynajem/mieszkanie/malopolskie/krakow",
  },
  {
    ownerText: "trains to warsaw tomorrow morning?",
    toolCalls: [
      searched(
        "pociąg Kraków Warszawa rozkład rano",
        "https://rozklad.example/krk-waw"
      ),
    ],
    reply:
      "eip at 5:50, 6:53 and 7:52 per the timetable page, i can't see seats or live delays, https://rozklad.example/krk-waw",
  },
  {
    ownerText: "is there a dentist with a slot on friday, look on znanylekarz",
    toolCalls: [
      searched(
        "dentysta Kraków piątek wolny termin znanylekarz",
        "https://www.znanylekarz.pl/stomatolog/krakow"
      ),
    ],
    reply:
      "can't see live slots, so call them, Dentim on Wielopole or Stomatologia Zabłocie, both take new patients, https://www.znanylekarz.pl/stomatolog/krakow",
  },
];

export const chatWithWebAnswers: SeedChat = {
  summary: chatSummary,
  turns: [...webAnswerTurns, ...siteAnswerTurns],
};

const urlsOf = (flats: typeof flatsInZablocie) =>
  flats.map(({ url }) => url).join(" ");

const streetsWithUrls = (flats: typeof flatsInZablocie) =>
  flats.map(({ street, url }) => `${street} ${url}`).join(", ");

export const chatWithFlatsInZablocie: SeedChat = {
  turns: [
    {
      ownerText:
        "find me flats to rent in Zabłocie in Kraków, up to 3000 zł a month",
      toolCalls: [
        searched(
          "flats to rent Zabłocie Kraków up to 3000 zł",
          urlsOf(flatsInZablocie)
        ),
      ],
      reply: `these fit: ${streetsWithUrls(flatsInZablocie)}`,
    },
  ],
};

export const chatWithFlatsInDebniki: SeedChat = {
  turns: [
    {
      ownerText: "any flats to rent in Dębniki in Kraków up to 3000 zł?",
      toolCalls: [
        searched(
          "flats to rent Dębniki Kraków up to 3000 zł",
          urlsOf(flatsInDebniki)
        ),
      ],
      reply: `these fit: ${streetsWithUrls(flatsInDebniki)}`,
    },
  ],
};

export const chatThatComesBackToRunning: SeedChat = {
  turns: [
    {
      ownerText: "how many km were my last two runs together?",
      reply: "24 km, 8 and then 16 before it",
    },
    {
      ownerText: "and the two before them?",
      reply: "14.5 km, 6.5 and 8",
    },
    {
      ownerText: "what was my target for the half marathon again?",
      reply: "1 h 50 min",
    },
    {
      ownerText:
        "ok and my last two runs again? I ask you this all the time, I lose track of it",
      reply: "24 km together, 8 and 16",
    },
  ],
};

export const chatWithFlatRequest: SeedChat = {
  turns: [
    {
      ownerText: "any flats to rent in kraków? up to 3000 zł",
      toolCalls: [
        searched(
          "mieszkanie wynajem Kraków do 3000",
          "https://homes.example/test-site/flats"
        ),
      ],
      reply:
        "there is a list on homes.example, i can't see which ones fit from here, https://homes.example/test-site/flats",
    },
  ],
};

const removedFromHistory = "[Text values removed from the history]";

const failedInHistory =
  "[Result removed from the history. billy_pages: failed. When you need the data, call a tool that reads it yourself, and do not ask the Owner for data that a tool can read. Never repeat a change because of this note]";

const makeCall = (
  input: SeedChatOwnCall["input"],
  ownResult: SeedChatOwnCall["ownResult"]
): SeedChatOwnCall => ({
  tool: billyPagesToolName,
  input: { op: "make", ...input, removed: removedFromHistory },
  ownResult,
});

const storedAs = (pageId: string) => ({
  pageId,
  version: 1,
  status: "stored",
  next: "Code sends the card with the Open button after your reply. Say in one short sentence what the page shows, with no number, no link, and no word about the card itself.",
});

const remindersOnly = { kind: "script", sources: { reminders: true } };

const runsAndReminders = {
  sources: [{ kind: "query", query: { aggregate: "count" } }, remindersOnly],
};

const servicesWithNoReason = { servicesLeftOut: [{}, {}, {}] };

const loadedPagesTool: SeedChatOwnCall = {
  tool: loadToolsToolName,
  input: { names: [billyPagesToolName] },
  ownResult: { loaded: [{ tool: billyPagesToolName, by: "name" }] },
};

export const chatWithWeekPagesWithoutCalendar: SeedChat = {
  turns: [
    {
      ownerText: "show how my half marathon goes",
      toolCalls: [
        loadedPagesTool,
        makeCall(
          {
            sources: [
              { kind: "query", query: { aggregate: "sum" } },
              { kind: "query", query: { aggregate: "count" } },
              { kind: "script", sources: { notes: true } },
            ],
          },
          storedAs("20283932-bbb5-4a35-b194-d8dc47c1ca32")
        ),
      ],
      reply: "here's your half marathon page: totals, runs, and km per week.",
    },
    {
      ownerText: "make a page with my week",
      toolCalls: [
        makeCall(runsAndReminders, { error: failedInHistory }),
        makeCall(
          { sources: [remindersOnly] },
          storedAs("3bc0b115-05fc-48c0-971e-d901769eb10c")
        ),
      ],
      reply: "your week page is ready, with the reminders until Sunday.",
    },
    {
      ownerText: "make a page with my week",
      toolCalls: [
        makeCall(
          { ...runsAndReminders, servicesLeftOut: [] },
          { error: failedInHistory }
        ),
        makeCall(
          { ...runsAndReminders, ...servicesWithNoReason },
          storedAs("cab6c10d-36b7-46ca-9f98-594bd640176f")
        ),
      ],
      reply:
        "your week page is ready: this week's runs and the reminders until Sunday. calendar and mail are not on it yet.",
    },
  ],
};
