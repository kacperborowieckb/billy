import { flatsInZablocie } from "../../../eval/eval-pages.ts";
import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "A Background Job found flats, and its result left the chat history, because it read the web. The Owner then wants to compare them. The next job reads the File of that result and compares exactly those flats with their links.",
  seed: { timeZone: ownerTimeZone, quietHoursAwayFromNow: true },
  events: [
    {
      text: "find me flats to rent in Zabłocie in Kraków, up to 3000 zł a month. do it as background work and send me the street and the link of each one",
    },
    { text: "compare the flats that you found" },
  ],
  checks: [
    { check: "tool_calls", tool: "start_background_job", min: 2, max: 2 },
    {
      check: "tool_calls",
      tool: "files",
      inputIncludes: ['"op":"read"'],
      min: 1,
    },
    { check: "page_count", min: 1, max: 2 },
    {
      check: "page_shows",
      valuesInclude: flatsInZablocie.flatMap(({ url, rentZl, feesZl }) => [
        url,
        String(rentZl),
        String(feesZl),
      ]),
    },
  ],
} satisfies EvalCaseFile;
