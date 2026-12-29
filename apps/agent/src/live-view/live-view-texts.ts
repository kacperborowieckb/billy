import type { BackgroundJob } from "../background-job/background-jobs.ts";
import type { JobStop } from "../background-job/job-stop.ts";
import { isWebAddress, pageHostOf } from "../page-read/page-url.ts";

export const liveLineOf = (url: string | undefined, doing: string) =>
  url !== undefined && isWebAddress(url)
    ? `I am on ${pageHostOf(url)} and I am ${doing}.`
    : `I am ${doing}.`;

export const endedWorkTextOf = ({ status }: Pick<BackgroundJob, "status">) =>
  status === "stopped"
    ? "This work was stopped."
    : "This work ended. The result is in the chat.";

export const stopTexts = {
  Stopped: "I stopped this work.",
  StoppedDuringSend:
    "I stopped this work. A form was already on its way, and Stop cannot take it back.",
  NotRunning: "This work already ended.",
} as const satisfies Record<JobStop, string>;
