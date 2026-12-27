import { Array as Arr, Effect, Schema } from "effect";

import type {
  RepliedJobs,
  RepliedJobsOf,
} from "../form-send/replied-form-cards.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { turnEventOf } from "../personal-agent/burst.ts";
import type { Inbox } from "../personal-agent/inbox.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { BackgroundJobs } from "./background-jobs.ts";
import { ownMessagesOf } from "./job-start.ts";
import { startAgainRule } from "./job-states-section.ts";
import type { JobSteering, JobSteeringOutcome } from "./job-steering.ts";
import { messageBackgroundJobToolName } from "./message-background-job-tool-name.ts";
import { startBackgroundJobToolName } from "./start-background-job-tool-name.ts";
import type { SteerJob } from "./steer-job.ts";

export const steeringNeedsOwnerWordsMessage =
  "Code passed nothing to the Background Job, because no message of this request has words that the Owner wrote. Tell the Owner that a job takes only their own words. Nothing changed.";

export const jobEndedMessage = `This Background Job has ended, so it takes no more words. ${startAgainRule} Else tell the Owner plainly that the job is already over and that nothing changed.`;

export const jobNotFoundMessage =
  "No Background Job has this id. Tell the Owner that you could not find the job and that nothing changed.";

export const noRunningJobMessage = `No Background Job runs now. ${startAgainRule} Else tell the Owner plainly that there is no running job to pass this to and that nothing changed.`;

export const severalRunningJobsMessage =
  "More than one Background Job runs now. Call this tool again with the jobId of the job that the Owner means. If you do not know which job, ask the Owner. Nothing changed.";

export const jobNotSteeredMessage =
  "Code could not pass the words to the Background Job. Tell the Owner that nothing changed.";

export const otherJobRepliedMessage = (jobIds: readonly string[]) =>
  `The Owner replied to the card of another job, so code passed nothing to this one. The reply is about: ${jobIds.join(", ")}. Nothing changed.`;

const MessageBackgroundJobInput = Schema.Struct({
  jobId: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description: `The id of the job, from ${startBackgroundJobToolName}. Leave it out when only one job runs.`,
      })
    )
  ),
  withMessageBefore: Schema.Boolean.pipe(
    Schema.annotate({
      description:
        'True when this message only answers your question, such as "the one for the team" after you asked which job they mean. What the Owner wants is then in their message before it, and code passes that one too. False when this message says by itself what they want.',
    })
  ),
});

type JobSteeringInput = typeof MessageBackgroundJobInput.Type;

interface MessageJobServices extends Omit<RecordedToolServices, "eventId"> {
  readonly backgroundJobs: BackgroundJobs["Service"];
  readonly inbox: Pick<Inbox["Service"], "ownWordsBefore">;
  readonly steerJob: SteerJob;
  readonly repliedJobsOf: RepliedJobsOf;
}

type NotPassed = Exclude<JobSteeringOutcome, "Steered" | "AlreadySteered">;

const refusalOf: Record<NotPassed, string> = {
  Ended: jobEndedMessage,
  NotFound: jobNotFoundMessage,
};

const notSteered = () => new ToolFailed({ message: jobNotSteeredMessage });

const jobIdOf = (
  backgroundJobs: BackgroundJobs["Service"],
  repliedJobs: RepliedJobs,
  { jobId }: JobSteeringInput
) => {
  const [onlyReplied, ...otherReplied] = new Set(repliedJobs.values());
  const known = jobId ?? (otherReplied.length === 0 ? onlyReplied : undefined);
  return known === undefined
    ? backgroundJobs.running.pipe(
        Effect.map((running) =>
          running
            .filter(({ origin }) => origin === "owner_message")
            .map((job) => job.jobId)
        ),
        Effect.mapError(notSteered),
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
    : Effect.succeed(known);
};

const messageWithNoJobBefore = Effect.fnUntraced(
  function* messageWithNoJobBefore(
    {
      backgroundJobs,
      inbox,
    }: Pick<MessageJobServices, "backgroundJobs" | "inbox">,
    eventId: string
  ) {
    const [before] = yield* inbox.ownWordsBefore(eventId, 1);
    return before === undefined ||
      (yield* backgroundJobs.steering.isOfAJob(before.eventId))
      ? []
      : [{ eventId: before.eventId, text: before.text }];
  }
);

const wordsFor = (
  jobId: string,
  ownMessages: readonly JobSteering[],
  repliedJobs: RepliedJobs
) =>
  ownMessages.filter(({ eventId }) => {
    const repliedJobId = repliedJobs.get(eventId);
    return repliedJobId === undefined || repliedJobId === jobId;
  });

export const messageBackgroundJobTool = (
  {
    backgroundJobs,
    inbox,
    steerJob,
    repliedJobsOf,
    progress,
    redactor,
  }: MessageJobServices,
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
      runsOutsideTransaction: true,
      failureMessage: jobNotSteeredMessage,
      work: Effect.fnUntraced(function* passWords(input) {
        const ownMessages = ownMessagesOf(burst);
        if (ownMessages.length === 0) {
          return yield* new ToolFailed({
            message: steeringNeedsOwnerWordsMessage,
          });
        }
        const repliedJobs = yield* repliedJobsOf(burst).pipe(
          Effect.mapError(notSteered)
        );
        const jobId = yield* jobIdOf(backgroundJobs, repliedJobs, input);
        const words = wordsFor(jobId, ownMessages, repliedJobs);
        if (!Arr.isReadonlyArrayNonEmpty(words)) {
          return yield* new ToolFailed({
            message: otherJobRepliedMessage([...new Set(repliedJobs.values())]),
          });
        }
        const earlier = input.withMessageBefore
          ? yield* messageWithNoJobBefore(
              { backgroundJobs, inbox },
              turnEventOf(burst).eventId
            ).pipe(Effect.mapError(notSteered))
          : [];
        const outcome = yield* steerJob(jobId, {
          turnEventId: eventId,
          words: Arr.appendAll(earlier, words),
        }).pipe(Effect.mapError(notSteered));
        if (outcome === "Ended" || outcome === "NotFound") {
          return yield* new ToolFailed({ message: refusalOf[outcome] });
        }
        return { passedToJob: true, jobId };
      }),
    }
  );
