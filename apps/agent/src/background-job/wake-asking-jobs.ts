import { Effect } from "effect";

import type { BackgroundJobs } from "./background-jobs.ts";

export const wakeAskingJobs = ({
  forms,
  wake,
}: Pick<BackgroundJobs["Service"], "forms" | "wake">) =>
  Effect.suspend(() => forms.jobsThatAsked).pipe(
    Effect.flatMap((jobIds) =>
      Effect.forEach(
        jobIds,
        (jobId) =>
          wake(jobId).pipe(
            Effect.catchTag("JobWorkflowFailed", ({ cause }) =>
              Effect.logWarning("A job that asked for a detail was not woken", {
                cause,
              })
            )
          ),
        { discard: true }
      )
    ),
    Effect.orDie
  );
