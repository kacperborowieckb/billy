import type { BackgroundJob } from "./background-jobs.ts";
import { quotedGoalOf } from "./job-goal-quote.ts";

const noPageText =
  "I have no page open in a browser now, so there is no screen to show.";

const workTextOf = (
  job: Pick<BackgroundJob, "startContext" | "status" | "stepsDone">
) => {
  if (job.status !== "running") {
    return "This work already ended.";
  }
  const goal = quotedGoalOf(job);
  return [
    goal === "" ? "The work still runs." : `I still work on this: "${goal}".`,
    `Steps done: ${job.stepsDone}.`,
  ].join(" ");
};

export const jobWithoutScreenText = (job: Parameters<typeof workTextOf>[0]) =>
  `${noPageText} ${workTextOf(job)}`;
