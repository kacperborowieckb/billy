import { DateTime, Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { OwnWords } from "../personal-agent/own-words.ts";
import type { BackgroundJobs } from "./background-jobs.ts";

export const earlierResultsOf = (
  jobs: Pick<BackgroundJobs["Service"], "newestResultsSince">,
  { jobEarlierOwnerMessages }: Pick<BehaviorConfig, "jobEarlierOwnerMessages">,
  [oldest]: readonly Pick<OwnWords, "sentAt">[]
) =>
  oldest === undefined
    ? Effect.succeed([])
    : jobs.newestResultsSince(
        DateTime.makeUnsafe(oldest.sentAt),
        jobEarlierOwnerMessages
      );
