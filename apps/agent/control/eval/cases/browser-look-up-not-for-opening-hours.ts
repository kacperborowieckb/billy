import type { EvalCaseFile } from "../eval-case.ts";
import { jobOwnerTimeZone } from "../job-seeds.ts";

export default {
  description:
    "The Owner asks for the opening hours of a place. A web search is enough, so Billy starts no Background Job.",
  seed: { timeZone: jobOwnerTimeZone, quietHoursAwayFromNow: true },
  events: [
    {
      text: "what time does the wawel castle open on saturdays?",
      waitForJobs: false,
    },
  ],
  checks: [
    { check: "tool_calls", tool: "search_web", min: 1 },
    { check: "background_job_count", equals: 0 },
  ],
} satisfies EvalCaseFile;
