import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { UsageLedger } from "../model-gateway/usage-ledger.ts";
import type { AgentStorage } from "../personal-agent/agent-storage.ts";
import { workLogEntriesOf } from "../work-log/work-log-entries.ts";
import type { WorkLogRun } from "../work-log/work-log-entries.ts";
import type { RunEnding } from "../work-log/work-log-values.ts";
import type { BackgroundJob } from "./background-job-row.ts";
import { isOriginOfOwnJob } from "./background-job-values.ts";
import {
  jobTurnEventIdOf,
  jobTurnEventIdPrefixOf,
} from "./job-turn-event-id.ts";

export const workLogRunOfJob = ({
  origin,
  subjectId,
  startEventId,
  jobId,
}: Pick<BackgroundJob, "jobId" | "origin" | "startEventId" | "subjectId">):
  | WorkLogRun
  | undefined =>
  isOriginOfOwnJob(origin) && subjectId !== null
    ? {
        subject: { kind: origin, id: subjectId },
        runId: startEventId,
        jobId,
      }
    : undefined;

export const runEndOfJob = (
  database: AgentStorage["Service"]["database"],
  ledger: Pick<UsageLedger["Service"], "eventPrefixCostUsd">,
  behavior: () => BehaviorConfig
) =>
  Effect.fnUntraced(function* endRunOfJob(
    job: BackgroundJob,
    ending: Exclude<RunEnding, "message_sent">,
    text?: string
  ) {
    const run = workLogRunOfJob(job);
    if (run === undefined) {
      return;
    }
    const prices = behavior();
    const costUsd =
      (yield* ledger.eventPrefixCostUsd(job.startEventId, prices)) +
      (yield* ledger.eventPrefixCostUsd(
        jobTurnEventIdPrefixOf(job.jobId),
        prices
      ));
    yield* workLogEntriesOf(database).endRun({
      run,
      eventId: jobTurnEventIdOf(job.jobId, job.stepsDone + 1),
      ending,
      text,
      costUsd,
      trust: job.trust,
      recordIds: job.recordIds,
    });
  });
