import { flatsInZablocie } from "../../../eval/eval-pages.ts";
import { chatWithFlatsInZablocie } from "../chat-seeds.ts";
import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner wants to compare the flats of an earlier answer. A Background Job reads the page of each flat and makes one page with the rent and the fees of each one.",
  seed: {
    timeZone: ownerTimeZone,
    quietHoursAwayFromNow: true,
    chat: chatWithFlatsInZablocie,
  },
  events: [{ text: "compare the flats that you found" }],
  checks: [
    { check: "page_count", min: 1, max: 1 },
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
