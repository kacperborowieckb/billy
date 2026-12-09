import type { ForgetStep } from "../forget/forget-steps.ts";
import type { BackgroundJobs } from "./background-jobs.ts";

export const backgroundJobsStepName = "stop and delete the background jobs";

export const backgroundJobsStep = (
  jobs: BackgroundJobs["Service"]
): ForgetStep => ({
  name: backgroundJobsStepName,
  isNeededFor: () => false,
  run: (forgetId) => jobs.deleteForgotten(forgetId),
});
