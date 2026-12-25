import { Cause, Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { NoToolInput, ToolFailed } from "../model-gateway/agent-tool.ts";
import type { Burst } from "../personal-agent/burst.ts";
import type { Inbox } from "../personal-agent/inbox.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { WakeReasons } from "../wake-reason/wake-reasons.ts";
import type { BackgroundJobs } from "./background-jobs.ts";
import {
  browserLookUpFirstRule,
  lookUpScreenshotText,
} from "./browser-look-up-rule.ts";
import { earlierOwnerMessagesOf } from "./earlier-owner-messages.ts";
import { earlierResultsOf } from "./earlier-results.ts";
import { jobOnlyAbilitiesText } from "./job-only-abilities.ts";
import { startPartsOfBurst } from "./job-start.ts";
import { startBackgroundJobToolName } from "./start-background-job-tool-name.ts";
import { JobRefused, wakeReasonOfRefusal } from "./start-job.ts";
import type { JobRefusal, JobRequest } from "./start-job.ts";

export const jobNeedsOwnerWordsMessage =
  "Code did not start a Background Job, because no message of this request has words that the Owner wrote. Tell the Owner that you start long work only when they ask for it in their own words. Nothing runs.";

export const tooManyRunningJobsMessage = (maxRunningJobs: number) =>
  `Code did not start a Background Job, because ${maxRunningJobs} jobs of the Owner run already, and that is the most. Tell the Owner plainly that you cannot start this work now, because ${maxRunningJobs} jobs run already, and that they can tell you to stop one or wait until one ends. Nothing runs.`;

export const jobNotStartedMessage =
  "The Background Job could not be started. Tell the Owner that you could not start the work and that nothing runs.";

const refusalMessageOf = (
  reason: JobRefusal,
  { maxRunningBackgroundJobs }: BehaviorConfig
) => {
  if (reason === "no_consent") {
    return jobNeedsOwnerWordsMessage;
  }
  return reason === "no_free_place"
    ? tooManyRunningJobsMessage(maxRunningBackgroundJobs)
    : jobNotStartedMessage;
};

export type StartJob = (
  request: JobRequest,
  behavior: BehaviorConfig
) => Effect.Effect<string, JobRefused>;

interface StartJobServices extends Omit<RecordedToolServices, "eventId"> {
  readonly startJob: StartJob;
  readonly inbox: Pick<Inbox["Service"], "ownWordsBefore">;
  readonly backgroundJobs: Pick<
    BackgroundJobs["Service"],
    "newestResultsSince"
  >;
  readonly behavior: BehaviorConfig;
  readonly wakeReasons: Pick<WakeReasons["Service"], "recordJobStart">;
}

const notStarted = () => new ToolFailed({ message: jobNotStartedMessage });

const refusalIn = (cause: Cause.Cause<unknown>) =>
  Cause.findErrorOption(cause).pipe(
    Option.filter((error) => error instanceof JobRefused)
  );

export const startBackgroundJobTool = (
  {
    startJob,
    inbox,
    backgroundJobs,
    behavior,
    progress,
    redactor,
    wakeReasons,
  }: StartJobServices,
  burst: Burst,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: startBackgroundJobToolName,
      ability: {
        group: "Background Jobs",
        hint: "Look up free times, timetables, prices for a date, or a filtered list on a website with a browser, or do long work, such as a summary of many Notes, when the Owner asks in their own message.",
        core: true,
      },
      description: `Start a Background Job: long work that runs outside this chat, for example a summary of many Notes or research that takes longer than one reply. ${jobOnlyAbilitiesText} ${browserLookUpFirstRule} ${lookUpScreenshotText} It takes no input: code gives the job the message of the Owner, their messages before it, and the results of your earlier jobs in this chat, so the job knows what words such as "those hotels" mean. The chat stays free meanwhile.`,
      inputSchema: NoToolInput,
      callClass: "Read",
      failureMessage: (cause) =>
        Option.match(refusalIn(cause), {
          onNone: () => jobNotStartedMessage,
          onSome: ({ reason }) => refusalMessageOf(reason, behavior),
        }),
      afterFailure: (cause) =>
        Option.match(refusalIn(cause), {
          onNone: () => Effect.void,
          onSome: ({ reason }) =>
            wakeReasons
              .recordJobStart(
                eventId,
                { kind: "chat", id: eventId },
                wakeReasonOfRefusal[reason]
              )
              .pipe(Effect.orDie),
        }),
      work: Effect.fnUntraced(function* work() {
        const earlier = yield* earlierOwnerMessagesOf(
          inbox,
          behavior,
          burst
        ).pipe(Effect.mapError(notStarted));
        const results = yield* earlierResultsOf(
          backgroundJobs,
          behavior,
          earlier
        ).pipe(Effect.mapError(notStarted));
        const jobId = yield* startJob(
          {
            subject: { origin: "owner_message", burst },
            startEventId: eventId,
            ...startPartsOfBurst(burst, earlier, results),
          },
          behavior
        );
        return { started: true, jobId };
      }),
    }
  );
