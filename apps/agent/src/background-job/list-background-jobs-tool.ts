import { DateTime, Effect, Option } from "effect";

import { NoToolInput } from "../model-gateway/agent-tool.ts";
import type { NoteToolServices } from "../notes/note-tool-services.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { localTimeOf } from "../time/local-time.ts";
import type { JobOrigin } from "./background-job-values.ts";
import type { BackgroundJobs } from "./background-jobs.ts";
import { listBackgroundJobsToolName } from "./list-background-jobs-tool-name.ts";
import type { RunningJob } from "./running-jobs.ts";
import { stopBackgroundJobToolName } from "./stop-background-job-tool-name.ts";

export const jobsNotListedMessage =
  "The Background Jobs could not be listed. Tell the Owner that you cannot see their running work now.";

export interface RunningJobsServices extends Pick<
  NoteToolServices,
  "ownerTimeZone"
> {
  readonly backgroundJobs: BackgroundJobs["Service"];
}

type ListJobsServices = RecordedToolServices & RunningJobsServices;

const starterNames = {
  owner_message: "owner",
  schedule: "scheduled_task",
  trigger: "watch",
  goal_plan: "billy",
} as const satisfies Record<JobOrigin, string>;

const pageUpdateStarter = "page_update";

export type ListedStarter =
  | (typeof starterNames)[JobOrigin]
  | typeof pageUpdateStarter;

export const listedStarters: readonly ListedStarter[] = [
  ...Object.values(starterNames),
  pageUpdateStarter,
];

const shownTimeIn =
  (timeZone: Option.Option<DateTime.TimeZone>) => (instant: string) =>
    Option.match(timeZone, {
      onNone: () => instant,
      onSome: (zone) => localTimeOf(DateTime.makeUnsafe(instant), zone),
    });

const listedJobOf = (
  {
    jobId,
    origin,
    updatesPage,
    goal,
    startedAt,
    stepsDone,
    waitsForOwner,
    waitsForPlace,
    openWait,
    waitsForBudgetUntil,
  }: RunningJob,
  shownTime: (instant: string) => string
) => ({
  jobId,
  startedBy: updatesPage ? pageUpdateStarter : starterNames[origin],
  goal,
  startedAt: shownTime(startedAt),
  stepsDone,
  waitsForOwnerTap: waitsForOwner,
  waitsForOtherJobs: waitsForPlace,
  ...(openWait === undefined
    ? {}
    : {
        waitsUntil: shownTime(openWait.until),
        ...(openWait.triggerId === undefined
          ? {}
          : { waitsForWatchId: openWait.triggerId }),
      }),
  ...(waitsForBudgetUntil === undefined
    ? {}
    : { waitsForBudgetUntil: shownTime(waitsForBudgetUntil) }),
});

export const listedRunningJobs = Effect.fnUntraced(function* listedRunningJobs({
  backgroundJobs,
  ownerTimeZone,
}: RunningJobsServices) {
  const shownTime = shownTimeIn(yield* ownerTimeZone);
  const jobs = yield* backgroundJobs.running;
  return jobs.map((job) => listedJobOf(job, shownTime));
});

export const listBackgroundJobsTool = ({
  backgroundJobs,
  ownerTimeZone,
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
      description: `List the Background Jobs that still run, also when the Owner asks what you are doing now. Each time is in the local time of the Owner, or in UTC, with a Z at its end, when their time zone is not known. A job has the goal, what started the job, the start time, the number of steps done, and whether the job waits for a tap of the Owner on a card or until another job ends. waitsUntil says that the job rests until that time, and waitsForWatchId that a match of that watch wakes it before. waitsForBudgetUntil says that the money for own work of today is spent, and the job goes on by itself at that time. startedBy owner is a request in the chat. startedBy scheduled_task and watch are work that a Scheduled Task or a watch of the Owner started. startedBy page_update is the Update button that the Owner tapped on a page. A job with startedBy billy is work that you started by yourself for a goal of the Owner: say so. An empty list means that no job runs. The Owner can stop each job in words: then call ${stopBackgroundJobToolName} with its jobId. For a job with another starter than owner, code adds a Show me button under this reply.`,
      inputSchema: NoToolInput,
      callClass: "Read",
      failureMessage: jobsNotListedMessage,
      work: () =>
        listedRunningJobs({ backgroundJobs, ownerTimeZone }).pipe(
          Effect.map((jobs) => ({ jobs }))
        ),
    }
  );
