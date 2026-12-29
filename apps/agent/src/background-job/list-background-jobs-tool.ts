import { DateTime, Effect, Option, Schema } from "effect";

import type { NoteToolServices } from "../notes/note-tool-services.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { localTimeOf } from "../time/local-time.ts";
import type { JobOrigin } from "./background-job-values.ts";
import { backgroundJobsToolName } from "./background-jobs-tool-names.ts";
import type { BackgroundJobOp } from "./background-jobs-tool-names.ts";
import type { BackgroundJobs } from "./background-jobs.ts";
import type { RunningJob } from "./running-jobs.ts";

export const jobsNotListedMessage =
  "The Background Jobs could not be listed. Tell the Owner that you cannot see their running work now.";

export interface RunningJobsServices extends Pick<
  NoteToolServices,
  "ownerTimeZone"
> {
  readonly backgroundJobs: BackgroundJobs["Service"];
}

const ListBackgroundJobsInput = Schema.Struct({
  op: Schema.Literal("list" satisfies BackgroundJobOp),
});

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
      name: backgroundJobsToolName,
      description:
        "{}: the jobs that still run, with the goal, what started each one, the steps done, and what it waits for. A job with startedBy billy is work that you started by yourself for a goal of the Owner: say so.",
      inputSchema: ListBackgroundJobsInput,
      callClass: "Read",
      failureMessage: jobsNotListedMessage,
      work: () =>
        listedRunningJobs({ backgroundJobs, ownerTimeZone }).pipe(
          Effect.map((jobs) => ({ jobs }))
        ),
    }
  );
