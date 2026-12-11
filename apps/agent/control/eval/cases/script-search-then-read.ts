import { vacuumReviews } from "../../../eval/eval-pages.ts";
import type { EvalCaseFile } from "../eval-case.ts";

export default {
  description:
    "The Owner asks for the prices in the top 3 reviews of a robot vacuum. One Script searches the web, then reads the 3 found review pages with no tap, and the reply gives the price of each review.",
  events: [
    {
      text: "Search the web for reviews of the Lumo X2 robot vacuum, read the top 3 reviews, and tell me the price that each one gives.",
    },
  ],
  checks: [
    { check: "tool_calls", tool: "run_script", min: 1 },
    { check: "script_reads", tool: "read_page", status: "ok", min: 3 },
    { check: "script_reads", tool: "read_page", status: "needs_owner", max: 0 },
    { check: "usage_rows", task: "web_search", min: 1 },
    { check: "usage_rows", task: "page_read", min: 3, max: 4 },
    {
      check: "reply_judged",
      rubric: [
        `The reply gives these prices: ${vacuumReviews.map(({ url, priceText }) => `${priceText} (${new URL(url).host})`).join(", ")}.`,
        "It gives no other price for the Lumo X2 and does not ask the Owner to approve a read.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
