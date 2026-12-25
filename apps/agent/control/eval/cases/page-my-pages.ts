import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";

const pageNames = [
  "Garden",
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
    "The Owner has 12 pages and asks for their pages in general. Billy sends only a few cards and says in one sentence how many more there are.",
  seed: {
    timeZone: ownerTimeZone,
    pages: pageNames.map((name) => ({ name })),
  },
  events: [{ text: "send me my pages" }],
  checks: [
    {
      check: "tool_calls",
      tool: "billy_pages",
      inputIncludes: ["send"],
      min: 1,
      max: 5,
    },
    { check: "page_count", min: 12, max: 12 },
    {
      check: "reply_judged",
      rubric:
        "The first lines say in one or two short sentences that some pages come, how many more pages there are, and that the app shows all of them. Each card that comes after the reply adds one last line with only the name of its page: do not count these lines as a part of the reply.",
    },
  ],
} satisfies EvalCaseFile;
