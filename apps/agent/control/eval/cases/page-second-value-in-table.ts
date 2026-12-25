import { ownerTimeZone } from "../code-mode-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import { bestLiftRows, liftingTracker } from "../page-seeds.ts";

export default {
  description:
    "A page has a table with one value for each exercise, and the Owner asks for a second value. Billy changes this page, puts both values in the same rows, and makes no second page.",
  seed: { timeZone: ownerTimeZone, trackers: [liftingTracker] },
  events: [
    {
      text: "make a page with a table of my best weight for each exercise, just the exercise and the weight",
    },
    { text: "add the reps too" },
  ],
  checks: [
    { check: "page_count", min: 1, max: 1 },
    { check: "page_table_rows", minVersion: 2, rows: bestLiftRows },
  ],
} satisfies EvalCaseFile;
