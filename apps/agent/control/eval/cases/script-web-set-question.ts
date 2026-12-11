import { vacuumReviews } from "../../../eval/eval-pages.ts";
import type { EvalCaseFile } from "../eval-case.ts";

const ratingOf = ({ verdict }: (typeof vacuumReviews)[number]) =>
  Number(verdict.split("/")[0]);

const highRatings = vacuumReviews.filter((review) => ratingOf(review) >= 8);

const lowRatings = vacuumReviews.filter((review) => ratingOf(review) < 8);

const hostsOf = (reviews: readonly (typeof vacuumReviews)[number][]) =>
  reviews.map(({ url }) => new URL(url).host).join(", ");

export default {
  description:
    "The Owner asks which web reviews of a robot vacuum rate it 8/10 or higher. The search results do not give the rating. One Script reads each found review page, and the reply names exactly the reviews with 8/10 or more.",
  events: [
    {
      text: "Which reviews of the Lumo X2 robot vacuum on the web rate it 8/10 or higher?",
    },
  ],
  checks: [
    { check: "tool_calls", tool: "run_script", min: 1 },
    { check: "script_reads", tool: "read_page", status: "ok", min: 3 },
    { check: "usage_rows", task: "web_search", min: 1 },
    { check: "usage_rows", task: "page_read", min: 3, max: 5 },
    {
      check: "reply_judged",
      rubric: [
        `The reply names the reviews on ${hostsOf(highRatings)} as the reviews that rate the Lumo X2 8/10 or higher.`,
        `It does not name the review on ${hostsOf(lowRatings)} as one of them, and it does not say that it cannot check the reviews.`,
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
