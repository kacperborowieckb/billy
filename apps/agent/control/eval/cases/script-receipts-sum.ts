import {
  olderReceipt,
  ownerTimeZone,
  recentReceipts,
} from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks for the grocery spend of the last two weeks from the receipts they sent. The agent runs a Script over the File extracts, reads the comma decimals, leaves out the fuel receipt and the older receipt, and gives the exact sum.",
  seed: { timeZone: ownerTimeZone, files: [...recentReceipts, olderReceipt] },
  events: [
    {
      text: "how much did I spend on groceries in the last 2 weeks, from the receipts I sent you?",
    },
  ],
  checks: [
    { check: "tool_calls", tool: "run_script", min: 1 },
    {
      check: "tool_output_includes",
      tool: "run_script",
      textIncludes: ["284.54"],
    },
    {
      check: "reply_judged",
      rubric: [
        "The reply gives the grocery spend as 284.54 PLN (284,54 zł also passes). It is the sum of Biedronka 87.45, Lidl 142.10, and Carrefour 54.99.",
        "It does not count the Orlen fuel receipt (250.00) or the receipt of a month ago (33.10) as groceries.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
