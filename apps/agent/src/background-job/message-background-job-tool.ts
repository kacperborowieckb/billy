import { Effect, Option, Schema } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { BackgroundJobs } from "./background-jobs.ts";
import { ownWordsOf } from "./job-start.ts";
import { startAgainRule } from "./job-states-section.ts";
import type { JobSteeringOutcome } from "./job-steering.ts";
import { messageBackgroundJobToolName } from "./message-background-job-tool-name.ts";
import { startBackgroundJobToolName } from "./start-background-job-tool-name.ts";

export const steeringNeedsOwnerWordsMessage =
  "Code passed nothing to the Background Job, because no message of this request has words that the Owner wrote. Tell the Owner that a job takes only their own words. Nothing changed.";

export const jobEndedMessage = `This Background Job has ended, so it takes no more words. ${startAgainRule} Else tell the Owner plainly that the job is already over and that nothing changed.`;

export const jobNotFoundMessage =
  "No Background Job has this id. Tell the Owner that you could not find the job and that nothing changed.";

export const jobOfBillyMessage =
  "Billy started this Background Job for a goal of the Owner, so it takes no words. Nothing changed. Tell the Owner that they can stop it, or ask you for the same work in their own words.";

export const noRunningJobMessage = `No Background Job runs now. ${startAgainRule} Else tell the Owner plainly that there is no running job to pass this to and that nothing changed.`;

export const severalRunningJobsMessage =
  "More than one Background Job runs now. Call this tool again with the jobId of the job that the Owner means. If you do not know which job, ask the Owner. Nothing changed.";

export const jobNotSteeredMessage =
  "Code could not pass the words to the Background Job. Tell the Owner that nothing changed.";

const MessageBackgroundJobInput = Schema.Struct({
  jobId: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description: `The id of the job, from ${startBackgroundJobToolName}. Leave it out when only one job runs.`,
      })
    )
  ),
});

type JobSteeringInput = typeof MessageBackgroundJobInput.Type;

interface MessageJobServices extends Omit<RecordedToolServices, "eventId"> {
  readonly backgroundJobs: BackgroundJobs["Service"];
}

const refusalOf: Record<Exclude<JobSteeringOutcome, "Steered">, string> = {
  Ended: jobEndedMessage,
  NotFound: jobNotFoundMessage,
  StartedByBilly: jobOfBillyMessage,
};

const jobIdOf = (
  backgroundJobs: BackgroundJobs["Service"],
  { jobId }: JobSteeringInput
) =>
  jobId === undefined
    ? backgroundJobs.running.pipe(
        Effect.map((running) =>
          running
            .filter(({ origin }) => origin === "owner_message")
            .map((job) => job.jobId)
        ),
        Effect.mapError(
          () => new ToolFailed({ message: jobNotSteeredMessage })
        ),
        Effect.flatMap(([onlyJobId, ...others]) => {
          if (onlyJobId === undefined) {
            return Effect.fail(
              new ToolFailed({ message: noRunningJobMessage })
            );
          }
          return others.length === 0
            ? Effect.succeed(onlyJobId)
            : Effect.fail(
                new ToolFailed({ message: severalRunningJobsMessage })
              );
        })
      )
    : Effect.succeed(jobId);

export const messageBackgroundJobTool = (
  { backgroundJobs, progress, redactor }: MessageJobServices,
  burst: Burst,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: messageBackgroundJobToolName,
      ability: {
        group: "Background Jobs",
        hint: "Pass the words of the Owner to a running job.",
      },
      description: `Pass the Owner's words of this request to a running Background Job, for example "only the top 3" or "also check the appendix". Code takes the words from the Owner's own messages of this request; you write no text. The next step of the job reads them. They are not an approval: each change that the job proposes still waits for the Owner's tap. After the call, reply in one short sentence that the job will take it into account.`,
      inputSchema: MessageBackgroundJobInput,
      callClass: "Read",
      failureMessage: jobNotSteeredMessage,
      work: (input) =>
        Option.match(ownWordsOf(burst), {
          onNone: () =>
            Effect.fail(
              new ToolFailed({ message: steeringNeedsOwnerWordsMessage })
            ),
          onSome: (text) =>
            Effect.gen(function* steerJob() {
              const jobId = yield* jobIdOf(backgroundJobs, input);
              const outcome = yield* backgroundJobs.steering
                .steer(jobId, { eventId, text })
                .pipe(
                  Effect.mapError(
                    () => new ToolFailed({ message: jobNotSteeredMessage })
                  )
                );
              if (outcome !== "Steered") {
                return yield* Effect.fail(
                  new ToolFailed({ message: refusalOf[outcome] })
                );
              }
              return { passedToJob: true, jobId };
            }),
        }),
    }
  );
