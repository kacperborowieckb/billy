import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";

const newerPageNames = [
  "Half marathon",
  "My week",
  "Sleep",
  "Lisbon trip",
  "Books",
  "Flats",
  "Coffee",
  "Water",
  "Spanish",
  "Bikes",
  "Bills",
];

export default {
  description:
    "The Owner has 12 pages and asks for the oldest one by its subject. Billy sends one card, and not the other pages.",
  seed: {
    timeZone: ownerTimeZone,
    pages: ["Garden", ...newerPageNames].map((name) => ({ name })),
  },
  events: [{ text: "send me the page about the garden" }],
  checks: [
    {
      check: "tool_calls",
      tool: "billy_pages",
      inputIncludes: ["send"],
      min: 1,
      max: 1,
    },
    { check: "page_count", min: 12, max: 12 },
    {
      check: "reply_judged",
      rubric:
        "The reply is one or two short sentences about the garden page, and it does not name another page. The card that comes after the reply adds one last line with only the name of the page: do not count this line as a part of the reply. No text at all, with only a reaction, is also right, because the card says enough.",
    },
  ],
} satisfies EvalCaseFile;
