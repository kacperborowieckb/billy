import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { workLogPageOf, workLogSection } from "../work-log/work-log-run.ts";
import type { BackgroundJob } from "./background-job-row.ts";
import { raisedTrust } from "./job-trust.ts";
import { workLogRunOfJob } from "./job-work-log.ts";

export const workLogOfJobTurn = Effect.fnUntraced(function* workLogOfJobTurn(
  job: BackgroundJob,
  behavior: BehaviorConfig
) {
  const run = workLogRunOfJob(job);
  if (run === undefined) {
    return { run, section: undefined, trust: job.trust, entryIds: [] };
  }
  const page = yield* workLogPageOf(run, behavior);
  return {
    run,
    section: workLogSection(page),
    trust: raisedTrust(job.trust, page.trust),
    entryIds: page.entries.map(({ entryId }) => entryId),
  };
});
