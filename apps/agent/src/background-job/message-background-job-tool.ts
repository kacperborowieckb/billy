import { Array as Arr, Effect, Option, Schema } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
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
import { jobIdField } from "./background-jobs-input-fields.ts";
import {
  backgroundJobsToolName,
  backgroundJobsWith,
} from "./background-jobs-tool-names.ts";
import type { BackgroundJobOp } from "./background-jobs-tool-names.ts";
import type { BackgroundJobs } from "./background-jobs.ts";
import type { JobHold, JobHoldOf } from "./job-hold.ts";
import { ownMessagesOf } from "./job-start.ts";
import { startAgainRule } from "./job-states-section.ts";
import type { JobSteering, JobSteeringOutcome } from "./job-steering.ts";
import type { RunningJob } from "./running-jobs.ts";
import type { SteerJob } from "./steer-job.ts";

export const steeringNeedsOwnerWordsMessage =
  "Code passed nothing to the Background Job, because no message of this request has words that the Owner wrote. Tell the Owner that a job takes only their own words. Nothing changed.";

export const jobEndedMessage = `This Background Job has ended, so it takes no more words. ${startAgainRule} Else tell the Owner plainly that the job is already over and that nothing changed.`;

export const jobNotFoundMessage =
  "No Background Job has this id. Tell the Owner that you could not find the job and that nothing changed.";

export const noRunningJobMessage = `No Background Job runs now. ${startAgainRule} Else tell the Owner plainly that there is no running job to pass this to and that nothing changed.`;

export const severalRunningJobsMessage = `More than one Background Job runs now. Call ${backgroundJobsWith("message")} again with the jobId of the job that the Owner means. If you do not know which job, ask the Owner. Nothing changed.`;

export const jobNotSteeredMessage =
  "Code could not pass the words to the Background Job. Tell the Owner that nothing changed.";

export const otherJobRepliedMessage = (jobIds: readonly string[]) =>
  `The Owner replied to the card of another job, so code passed nothing to this one. The reply is about: ${jobIds.join(", ")}. Nothing changed.`;

const MessageBackgroundJobInput = Schema.Struct({
  op: Schema.Literal("message" satisfies BackgroundJobOp),
  jobId: Schema.optionalKey(jobIdField),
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
  readonly behavior: BehaviorConfig;
  readonly steerJob: SteerJob;
  readonly jobHoldOf: JobHoldOf;
  readonly repliedJobsOf: RepliedJobsOf;
}

type NotPassed = Exclude<JobSteeringOutcome, "Steered" | "AlreadySteered">;

const refusalOf: Record<NotPassed, string> = {
  Ended: jobEndedMessage,
  NotFound: jobNotFoundMessage,
};

const notSteered = () => new ToolFailed({ message: jobNotSteeredMessage });

const takesWordsWith =
  ({ forms }: BackgroundJobs["Service"]) =>
  ({ jobId, origin }: RunningJob) =>
    origin === "owner_message"
      ? Effect.succeed(true)
      : forms.ofJob(jobId).pipe(Effect.map((ofJob) => ofJob.length > 0));

const jobIdOf = (
  backgroundJobs: BackgroundJobs["Service"],
  repliedJobs: RepliedJobs,
  { jobId }: JobSteeringInput
) => {
  const [onlyReplied, ...otherReplied] = new Set(repliedJobs.values());
  const known = jobId ?? (otherReplied.length === 0 ? onlyReplied : undefined);
  return known === undefined
    ? backgroundJobs.running.pipe(
        Effect.flatMap(Effect.filter(takesWordsWith(backgroundJobs))),
        Effect.map((running) => running.map((job) => job.jobId)),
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

const wordsAddNote =
  "The words only change the wish of the Owner. They do not show that an earlier message of yours was wrong, so take nothing back and do not apologize.";

const replyNoteOf = (hold: Option.Option<JobHold>) =>
  Option.match(hold, {
    onNone: () => wordsAddNote,
    onSome: (known) =>
      known._tag === "Paused"
        ? `${wordsAddNote} The Owner paused the work that you start by yourself, so this job goes on only after they resume it. Say that.`
        : `${wordsAddNote} The money for own work of today is spent, so this job goes on at ${known.until}. Say that, in the local time of the Owner.`,
  });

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
    behavior,
    steerJob,
    jobHoldOf,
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
      name: backgroundJobsToolName,
      description:
        '{jobId?, withMessageBefore}: pass the Owner\'s own words of this request to a running job, for example "only the top 3". Code takes the words from their messages. The words approve no change.',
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
        const hold = yield* jobHoldOf(behavior, jobId).pipe(
          Effect.mapError(notSteered)
        );
        return { passedToJob: true, jobId, note: replyNoteOf(hold) };
      }),
    }
  );
