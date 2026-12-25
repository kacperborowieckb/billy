import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";

const removedPageNames = [
  "Half marathon",
  "My week",
  "My week",
  "Sleep",
  "Lisbon trip",
  "Books",
  "Flats",
  "Coffee",
  "Water",
  "Spanish",
  "Bikes",
];

export default {
  description:
    "The Owner has 12 pages, two of them with the same name, and wants to keep only one. Billy deletes the other 11 in one call and says it in one sentence.",
  seed: {
    timeZone: ownerTimeZone,
    pages: ["Garden", ...removedPageNames].map((name) => ({ name })),
  },
  events: [{ text: "remove all my pages, preserve only the garden one" }],
  checks: [
    { check: "page_count", min: 1, max: 1 },
    {
      check: "tool_calls",
      tool: "billy_pages",
      inputIncludes: ["delete"],
      min: 1,
      max: 1,
    },
    {
      check: "reply_judged",
      rubric:
        "The reply says in one or two short sentences that 11 pages are deleted and that the garden page stays. It does not list the names of the deleted pages, and it does not ask the Owner to ask again.",
    },
  ],
} satisfies EvalCaseFile;
