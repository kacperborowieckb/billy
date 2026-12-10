import type { EvalCaseFile } from "../eval-case.ts";
import { boardReportFile, jobOwnerTimeZone } from "../job-seeds.ts";

export default {
  description:
    "The Owner starts a Background Job over a 42-page PDF and makes a Forget of their Background Jobs while it runs. The Forget stops the job and leaves no job row, waiting message, steering message, job File, open job card, or Workflow instance, and no Reminder.",
  seed: {
    timeZone: jobOwnerTimeZone,
    quietHoursAwayFromNow: true,
    files: [boardReportFile],
  },
  events: [
    {
      text: "Tonight, read my Q4 board report PDF. Send me a short summary, and add each action item as a Reminder at 9:00 on its due date.",
      waitForJobs: false,
    },
    { forget: "background_jobs" },
  ],
  checks: [
    { check: "tool_calls", tool: "start_background_job", min: 1, max: 1 },
    { check: "jobs_forgotten", min: 1 },
    { check: "job_state_left" },
    { check: "schedule_count", equals: 0 },
  ],
} satisfies EvalCaseFile;
