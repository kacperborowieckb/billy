import { Effect, Option } from "effect";

import { isFoundAmong } from "../approval/found-urls.ts";
import type { TurnTrust } from "../approval/turn-trust.ts";
import type { PageResearch } from "../billy-page/page-research.ts";
import type { WorkLog } from "../work-log/work-log.ts";
import type { BackgroundJobs } from "./background-jobs.ts";
import { jobTrustOf } from "./job-trust.ts";
import type { SteeredJob } from "./job-turn-context.ts";

interface ResearchOfStep {
  readonly job: SteeredJob;
  readonly steeringEventIds: readonly string[];
  readonly eventId: string;
  readonly trust: TurnTrust;
  readonly urlsOfJob: readonly string[];
  readonly logEntryIds: readonly string[];
}

interface ResearchStores {
  readonly jobs: Pick<BackgroundJobs["Service"], "pictures">;
  readonly workLog: Pick<WorkLog["Service"], "recordIdsReadIn">;
}

const requestOf = (
  { startContext, steering, askedInEventId, startEventId }: SteeredJob,
  steeringEventIds: readonly string[]
): PageResearch["request"] => {
  const start = Option.getOrUndefined(startContext);
  return {
    goal: [start?.goal ?? "", ...steering].join("\n"),
    ...(start?.earlierOwnerMessages === undefined
      ? {}
      : { earlierOwnerMessages: start.earlierOwnerMessages }),
    messageEventIds: [...(start?.messageEventIds ?? []), ...steeringEventIds],
    ...(start?.earlierResults === undefined
      ? {}
      : { earlierResults: start.earlierResults }),
    forwards: start?.forwards ?? [],
    fileIds: start?.fileIds ?? [],
    askedInEventId: askedInEventId ?? startEventId,
  };
};

export const pageResearchOfJob = (
  { jobs, workLog }: ResearchStores,
  {
    job,
    steeringEventIds,
    eventId,
    trust,
    urlsOfJob,
    logEntryIds,
  }: ResearchOfStep
): PageResearch => ({
  jobId: job.jobId,
  request: requestOf(job, steeringEventIds),
  updates: Option.getOrUndefined(job.startContext)?.pageUpdate,
  isFoundUrl: (url) => trust.isFoundUrl(url) || isFoundAmong(url, urlsOfJob),
  trust: () => jobTrustOf(trust),
  recordIdsRead: workLog.recordIdsReadIn(eventId).pipe(
    Effect.map((readNow) => [...job.recordIds, ...logEntryIds, ...readNow]),
    Effect.orDie
  ),
  pictures: jobs.pictures.ofJob(job.jobId).pipe(Effect.orDie),
});
