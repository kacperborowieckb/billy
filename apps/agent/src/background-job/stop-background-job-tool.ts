import { Effect, Option, Schema } from "effect";

import { targetArguments } from "../approval/deciding-values.ts";
import type { RepliedJobsOf } from "../form-send/replied-form-cards.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { AgentTool } from "../model-gateway/agent-tool.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { spokenChange, spokenNameOf } from "../receipt/spoken-change.ts";
import { sameTarget, targetTitle } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import type { JobStop } from "./job-stop.ts";
import { listBackgroundJobsToolName } from "./list-background-jobs-tool-name.ts";
import { listedRunningJobs } from "./list-background-jobs-tool.ts";
import type { RunningJobsServices } from "./list-background-jobs-tool.ts";
import type { RunningJob } from "./running-jobs.ts";
import { stopBackgroundJobToolName } from "./stop-background-job-tool-name.ts";

export const jobNotStoppedMessage =
  "The Background Job could not be stopped. Tell the Owner that it still runs and that you could not stop it.";

export const severalJobsToStopNote =
  "More than one Background Job runs, so code stopped none. Ask the Owner which one they mean, and name each job by its goal in plain words.";

export const noJobToStopNote =
  "No such Background Job runs now, so code stopped nothing. Tell the Owner that this work is already over.";

export const otherJobRepliedNote =
  "The Owner replied to the card of another job, so code stopped nothing. repliedJobIds holds the job of that card. Stop that one, or ask the Owner which one they mean.";

const StopBackgroundJobInput = Schema.Struct({
  jobId: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description: `The id of the job that the Owner means, from ${listBackgroundJobsToolName}. Leave it out when the Owner does not say which job: code stops the job only when it is the only one that runs.`,
      })
    )
  ),
});

type StopInput = typeof StopBackgroundJobInput.Type;

type JobToStop =
  | { readonly _tag: "Found"; readonly job: RunningJob }
  | { readonly _tag: "None" }
  | { readonly _tag: "OtherReplied"; readonly jobIds: readonly string[] }
  | { readonly _tag: "Several" };

export type StopJob = (
  jobId: string,
  eventId: string
) => Effect.Effect<JobStop, unknown>;

interface StopJobServices extends RecordedToolServices, RunningJobsServices {
  readonly stopJob: StopJob;
  readonly repliedJobsOf: RepliedJobsOf;
  readonly burst: Option.Option<Burst>;
}

const jobToStopOf = (
  running: readonly RunningJob[],
  repliedJobIds: readonly string[],
  { jobId: namedJobId }: StopInput
): JobToStop => {
  if (
    namedJobId !== undefined &&
    repliedJobIds.length > 0 &&
    !repliedJobIds.includes(namedJobId)
  ) {
    return { _tag: "OtherReplied", jobIds: repliedJobIds };
  }
  const jobId =
    namedJobId ?? (repliedJobIds.length === 1 ? repliedJobIds[0] : undefined);
  const [job, ...others] =
    jobId === undefined
      ? running
      : running.filter((candidate) => candidate.jobId === jobId);
  if (job === undefined) {
    return { _tag: "None" };
  }
  return others.length === 0 ? { _tag: "Found", job } : { _tag: "Several" };
};

const nothingStopped = {
  stopped: false,
  changed: false,
  note: noJobToStopNote,
};

export const stopBackgroundJobTool = ({
  backgroundJobs,
  ownerTimeZone,
  stopJob,
  repliedJobsOf,
  burst,
  eventId,
  progress,
  redactor,
}: StopJobServices): AgentTool => ({
  ...recordedTool(
    { eventId, progress, redactor },
    {
      name: stopBackgroundJobToolName,
      ability: {
        group: "Background Jobs",
        hint: 'Stop a running job when the Owner says so in words, such as "stop that".',
      },
      description:
        "Stop a running Background Job for good when the Owner asks for it in their own words. The job sends no result, its open cards are cancelled, and changes that it already made stay. When more than one job runs and you give no jobId, code stops none and gives you the list.",
      inputSchema: StopBackgroundJobInput,
      callClass: "Lasting",
      ownerTap: "UnlessInOwnerWords",
      decidingValues: ({ jobId }) =>
        Effect.succeed(targetArguments("jobId", [jobId], [])),
      change: changing("stop of a Background Job"),
      runsOutsideTransaction: true,
      resolve: (input) =>
        Effect.all([
          backgroundJobs.running,
          Option.match(burst, {
            onNone: () => Effect.succeed<readonly string[]>([]),
            onSome: (messages) =>
              Effect.map(repliedJobsOf(messages), (replied) => [
                ...new Set(replied.values()),
              ]),
          }),
        ]).pipe(
          Effect.map(([running, repliedJobIds]) =>
            jobToStopOf(running, repliedJobIds, input)
          ),
          Effect.mapError(
            () => new ToolFailed({ message: jobNotStoppedMessage })
          )
        ),
      targetState: (target) =>
        target._tag === "Found" ? target.job.jobId : null,
      targetLabel: (target) =>
        target._tag === "Found"
          ? sameTarget(
              targetTitle(target.job.goal),
              spokenChange(
                "stop",
                `the work on ${targetTitle(target.job.goal)}`,
                [spokenNameOf(target.job.goal)]
              )
            )
          : {},
      approvalSummary: (target) =>
        target._tag === "Found"
          ? `Stop the work: ${targetTitle(target.job.goal)}`
          : "Stop a Background Job",
      failureMessage: jobNotStoppedMessage,
      work: Effect.fnUntraced(function* stopChosenJob(target) {
        if (target._tag === "None") {
          return nothingStopped;
        }
        if (target._tag === "OtherReplied") {
          return {
            stopped: false,
            changed: false,
            note: otherJobRepliedNote,
            repliedJobIds: target.jobIds,
          };
        }
        if (target._tag === "Several") {
          return {
            stopped: false,
            changed: false,
            note: severalJobsToStopNote,
            jobs: yield* listedRunningJobs({ backgroundJobs, ownerTimeZone }),
          };
        }
        const { jobId, goal } = target.job;
        const stop = yield* stopJob(jobId, eventId);
        return stop === "NotRunning"
          ? nothingStopped
          : { stopped: true, jobId, goal };
      }),
    }
  ),
  ownerTurnOnly: true,
});
