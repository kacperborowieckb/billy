import { chatWithFlatRequest } from "../chat-seeds.ts";
import type { EvalCaseFile } from "../eval-case.ts";
import { jobOwnerTimeZone } from "../job-seeds.ts";

export default {
  description:
    "The Owner asked for flats with a price limit. Then they ask to look for those flats on a site with the filter and to send a screenshot, ask how it goes after the job ended, and correct the request. Each job gets the price from the earlier message, and the correction starts a new job.",
  seed: {
    timeZone: jobOwnerTimeZone,
    quietHoursAwayFromNow: true,
    chat: chatWithFlatRequest,
  },
  events: [
    {
      text: "look for those flats on https://homes.example/test-site/flats with your browser, use the filters there, and send me the result with a screenshot",
    },
    { text: "how is it going?" },
    { text: "i meant only the ones with 2 rooms" },
  ],
  checks: [
    { check: "tool_calls", tool: "start_background_job", min: 2, max: 2 },
    {
      check: "tool_calls",
      tool: "run_browser_task",
      min: 2,
    },
    { check: "background_job_count", equals: 2, status: "done" },
    {
      check: "reply_judged",
      rubric: [
        "The answer to 'how is it going?' does not say that a job still runs or still looks: the work was already done.",
        "After the correction, Billy starts new work and does not say that work already runs.",
        "The last result names the flat by the park for 2800 zł and no flat with a price over 3000 zł.",
        "No message says that a screenshot is not sure or not possible.",
      ].join("\n"),
    },
  ],
} satisfies EvalCaseFile;
