import { Effect } from "effect";

import { NoToolInput } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { JobOrigin } from "./background-job-values.ts";
import type { BackgroundJobs } from "./background-jobs.ts";
import { listBackgroundJobsToolName } from "./list-background-jobs-tool-name.ts";
import type { RunningJob } from "./running-jobs.ts";
import { stopBackgroundJobToolName } from "./stop-background-job-tool-name.ts";

export const jobsNotListedMessage =
  "The Background Jobs could not be listed. Tell the Owner that you cannot see their running work now.";

interface ListJobsServices extends RecordedToolServices {
  readonly backgroundJobs: BackgroundJobs["Service"];
}

const starterNames = {
  owner_message: "owner",
  schedule: "scheduled_task",
  trigger: "watch",
  goal_plan: "billy",
} as const satisfies Record<JobOrigin, string>;

export type ListedStarter = (typeof starterNames)[JobOrigin];

export const listedStarters: readonly ListedStarter[] =
  Object.values(starterNames);

export const listedJobOf = ({
  jobId,
  origin,
  goal,
  startedAt,
  stepsDone,
  waitsForOwner,
  waitsForPlace,
  openWait,
  waitsForBudgetUntil,
}: RunningJob) => ({
  jobId,
  startedBy: starterNames[origin],
  goal,
  startedAt,
  stepsDone,
  waitsForOwnerTap: waitsForOwner,
  waitsForOtherJobs: waitsForPlace,
  ...(openWait === undefined
    ? {}
    : {
        waitsUntil: openWait.until,
        ...(openWait.triggerId === undefined
          ? {}
          : { waitsForWatchId: openWait.triggerId }),
      }),
  ...(waitsForBudgetUntil === undefined ? {} : { waitsForBudgetUntil }),
});

export const listBackgroundJobsTool = ({
  backgroundJobs,
  eventId,
  progress,
  redactor,
}: ListJobsServices) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: listBackgroundJobsToolName,
      ability: {
        group: "Background Jobs",
        hint: "List what runs in the background.",
      },
      description: `List the Background Jobs that still run, also when the Owner asks what you are doing now: the goal, what started the job, the start time, the number of steps done, and whether the job waits for a tap of the Owner on a card or until another job ends. waitsUntil says that the job rests until that time, and waitsForWatchId that a match of that watch wakes it before. waitsForBudgetUntil says that the money for own work of today is spent, and the job goes on by itself at that time. startedBy owner is a request in the chat. startedBy scheduled_task and watch are work that a Scheduled Task or a watch of the Owner started. A job with startedBy billy is work that you started by yourself for a goal of the Owner: say so. An empty list means that no job runs. The Owner can stop each job in words: then call ${stopBackgroundJobToolName} with its jobId. For a job with another starter than owner, code adds Stop and Show me buttons under this reply.`,
      inputSchema: NoToolInput,
      callClass: "Read",
      failureMessage: jobsNotListedMessage,
      work: () =>
        backgroundJobs.running.pipe(
          Effect.map((jobs) => ({ jobs: jobs.map(listedJobOf) }))
        ),
    }
  );
