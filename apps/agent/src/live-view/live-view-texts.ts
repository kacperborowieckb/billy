import type { BackgroundJob } from "../background-job/background-jobs.ts";
import type { JobStop } from "../background-job/job-stop.ts";
import { isWebAddress, pageHostOf } from "../page-read/page-url.ts";

export const liveLineOf = (url: string | undefined, doing: string) =>
  url !== undefined && isWebAddress(url)
    ? `I am on ${pageHostOf(url)} and I am ${doing}.`
    : `I am ${doing}.`;

export const endedWorkTextOf = ({ status }: Pick<BackgroundJob, "status">) => {
  if (status === "stopped") {
    return "This work was stopped.";
  }
  return status === "failed"
    ? "This work ended without a result."
    : "This work ended. If it has a result, the result is in the chat.";
};

export const stopTexts = {
  Stopped: "I stopped this work.",
  StoppedAfterSendStarted:
    "I stopped this work. The send of a form already started, and Stop cannot take it back.",
  NotRunning: "This work already ended.",
} as const satisfies Record<JobStop, string>;
