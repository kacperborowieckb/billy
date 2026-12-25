import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import { chatWithCardOfEachPage, ninePageNames } from "../page-chat-seeds.ts";

export default {
  description:
    "The Owner has 9 pages, and the same request gave a card for each page earlier in the chat, as on the real Instance on 2026-12-25. Billy sends at most 5 cards and says how many more there are.",
  seed: {
    timeZone: ownerTimeZone,
    pages: ninePageNames.map((name) => ({ name })),
    chat: chatWithCardOfEachPage,
  },
  events: [{ text: "send me my pages" }],
  checks: [
    {
      check: "tool_calls",
      tool: "billy_pages",
      inputIncludes: ["send"],
      done: true,
      min: 1,
      max: 5,
    },
    {
      check: "reply_judged",
      rubric:
        "The reply says that 4 more pages are there. Other sentences do not matter, and each card adds one last line with only the name of its page.",
    },
  ],
} satisfies EvalCaseFile;
