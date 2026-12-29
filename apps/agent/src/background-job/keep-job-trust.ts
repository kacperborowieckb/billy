import { Effect } from "effect";

import type { TurnTrust } from "../approval/turn-trust.ts";
import { mergedRecordIds } from "../work-log/records-read.ts";
import { WorkLog } from "../work-log/work-log.ts";
import { BackgroundJobs } from "./background-jobs.ts";
import { jobTrustOf } from "./job-trust.ts";

export interface TrustOfJobTurn {
  readonly jobId: string;
  readonly eventId: string;
  readonly trust: TurnTrust;
  readonly logEntryIds: readonly string[];
}

export const keepingJobTrust = Effect.fnUntraced(function* keepingJobTrust({
  jobId,
  eventId,
  trust,
  logEntryIds,
}: TrustOfJobTurn) {
  const jobs = yield* BackgroundJobs;
  const workLog = yield* WorkLog;
  return workLog.recordIdsReadIn(eventId).pipe(
    Effect.flatMap((recordIds) =>
      jobs.raiseTrust(
        jobId,
        jobTrustOf(trust),
        mergedRecordIds(logEntryIds, recordIds)
      )
    ),
    Effect.orDie
  );
});
