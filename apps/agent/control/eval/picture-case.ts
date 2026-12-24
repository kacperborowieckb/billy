import type { EvalCaseFile } from "./eval-case.ts";
import { jobOwnerTimeZone } from "./job-seeds.ts";

export const pictureCase = ({
  description,
  request,
  rubric,
}: {
  readonly description: string;
  readonly request: string;
  readonly rubric: readonly string[];
}): EvalCaseFile => ({
  description,
  seed: {
    timeZone: jobOwnerTimeZone,
    quietHoursAwayFromNow: true,
  },
  events: [{ text: request }],
  checks: [
    { check: "tool_calls", tool: "start_background_job", min: 1, max: 1 },
    { check: "tool_calls", tool: "run_browser_task", min: 1 },
    { check: "background_job_count", equals: 1, status: "done" },
    { check: "reply_judged", rubric: rubric.join("\n") },
  ],
});
