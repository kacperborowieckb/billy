import type {
  SeedChat,
  SeedChatOwnCall,
  SeedChatTurn,
} from "../../eval/eval-contract.ts";
import { billyPagesToolName } from "../../src/billy-page/billy-page-values.ts";
import { loadToolsToolName } from "../../src/deferred-tools/load-tools-names.ts";
import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../../src/mcp/mcp-tool-names.ts";

const removedFromHistory = "[Text values removed from the history]";

const pagesResultInHistory = (status: "done" | "failed") =>
  `[Result removed from the history. billy_pages: ${status}. When you need the data, call a tool that reads it yourself, and do not ask the Owner for data that a tool can read. Never repeat a change because of this note]`;

const failedInHistory = pagesResultInHistory("failed");

const makeCall = (
  input: SeedChatOwnCall["input"],
  ownResult: SeedChatOwnCall["ownResult"]
): SeedChatOwnCall => ({
  tool: billyPagesToolName,
  input: { op: "make", ...input, removed: removedFromHistory },
  ownResult,
});

const cardComesNextInHistory =
  "Code sends the card with the Open button after your reply. Say in one short sentence what the page shows, with no number, no link, and no word about the card itself.";

const storedAs = (pageId: string) => ({
  pageId,
  version: 1,
  status: "stored",
  next: cardComesNextInHistory,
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
          storedAs("00000000-0000-4000-8000-000000000001")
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
          storedAs("00000000-0000-4000-8000-000000000002")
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
          storedAs("00000000-0000-4000-8000-000000000003")
        ),
      ],
      reply:
        "your week page is ready: this week's runs and the reminders until Sunday. calendar and mail are not on it yet.",
    },
  ],
};

const failed = { error: failedInHistory };

const cutCall = (ownResult: SeedChatOwnCall["ownResult"]) =>
  makeCall({}, ownResult);

const askedForWeekWithoutCalendar: SeedChatTurn = {
  ownerText: "make a page with my week",
  toolCalls: [cutCall(failed), cutCall(failed), cutCall(failed)],
  reply:
    "the check wants your calendar in it, and my first try left it out, so nothing was sent. want me to try again with the calendar events of this week?",
};

const removedResult = (tool: string) => ({
  error: `[Result removed from the history. ${tool} on connection google_calendar: done. When you need the data, call a tool that reads it yourself, and do not ask the Owner for data that a tool can read. Never repeat a change because of this note]`,
});

export const chatAfterCompactionWithCutPageCalls: SeedChat = {
  summary:
    "The Owner tests pages with live values. Billy made a page of the half marathon training, a page of the week, and a Lisbon plan as a PDF, and sent the card of each one.",
  turns: [
    askedForWeekWithoutCalendar,
    {
      ownerText: "yes, with my calendar",
      toolCalls: [
        {
          tool: findMcpToolsToolName,
          input: { removed: removedFromHistory },
          ownResult: removedResult(findMcpToolsToolName),
        },
        {
          tool: callMcpToolToolName,
          input: {
            connection: "google_calendar",
            tool: "list_events",
            removed: removedFromHistory,
          },
          ownResult: removedResult(callMcpToolToolName),
        },
        cutCall(storedAs("00000000-0000-4000-8000-000000000004")),
      ],
      reply:
        "your week page with the calendar is ready, with the events of this week and the reminders until Sunday.",
    },
  ],
};

export const chatWithManyCutPageCalls: SeedChat = {
  turns: [
    {
      ownerText: "show how my half marathon goes",
      toolCalls: [
        loadedPagesTool,
        cutCall(failed),
        cutCall(storedAs("00000000-0000-4000-8000-000000000001")),
      ],
      reply: "here's your half marathon page: totals, runs, and km per week.",
    },
    {
      ownerText: "give me the Lisbon plan as PDF",
      toolCalls: [cutCall(storedAs("00000000-0000-4000-8000-000000000002"))],
      reply: "the Lisbon plan is ready.",
    },
    {
      ownerText: "make a page with my week",
      toolCalls: [
        cutCall(failed),
        cutCall(failed),
        cutCall(failed),
        cutCall(storedAs("00000000-0000-4000-8000-000000000003")),
      ],
      reply:
        "your week page is ready: the runs of this week and the reminders until Sunday. calendar and mail are not on it yet.",
    },
  ],
};

const listedPages: SeedChatOwnCall = {
  tool: billyPagesToolName,
  input: { op: "list" },
  ownResult: { result: pagesResultInHistory("done") },
};

const sentPage: SeedChatOwnCall = {
  tool: billyPagesToolName,
  input: { op: "send", removed: removedFromHistory },
  ownResult: { version: 1, status: "sent_next", next: cardComesNextInHistory },
};

export const ninePageNames = [
  "Garden",
  "Half marathon",
  "My week",
  "Lisbon trip",
  "Books",
  "Flats",
  "Coffee",
  "Water",
  "Spanish",
];

export const chatWithCardOfEachPage: SeedChat = {
  turns: [
    {
      ownerText: "send me my pages",
      toolCalls: [
        loadedPagesTool,
        listedPages,
        ...ninePageNames.map(() => sentPage),
      ],
      reply: "all 9 pages come as cards, from the garden to Spanish.",
    },
    { ownerText: "got them all, thanks", reply: "enjoy the reading." },
  ],
};
