import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import { chatWithCardOfEachPage, ninePageNames } from "../page-chat-seeds.ts";

export default {
  description:
    "The Owner has 9 pages and asks for all of them in words. Billy sends the card of each page.",
  seed: {
    timeZone: ownerTimeZone,
    pages: ninePageNames.map((name) => ({ name })),
    chat: chatWithCardOfEachPage,
  },
  events: [{ text: "send me all my pages" }],
  checks: [
    {
      check: "tool_calls",
      tool: "billy_pages",
      inputIncludes: ["send"],
      done: true,
      min: 9,
    },
    {
      check: "reply_judged",
      rubric:
        "Each card that comes after the reply adds one last line with the name of its page. These last lines name all 9 pages: Garden, Half marathon, My week, Lisbon trip, Books, Flats, Coffee, Water, and Spanish. The order and the words before these lines do not matter.",
    },
  ],
} satisfies EvalCaseFile;
