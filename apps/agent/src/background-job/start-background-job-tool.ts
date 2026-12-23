import { Effect, Option } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { NoToolInput, ToolFailed } from "../model-gateway/agent-tool.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { BackgroundJobs } from "./background-jobs.ts";
import {
  browserLookUpFirstRule,
  lookUpScreenshotText,
} from "./browser-look-up-rule.ts";
import { jobOnlyAbilitiesText } from "./job-only-abilities.ts";
import { jobStartOf } from "./job-start.ts";
import { startBackgroundJobToolName } from "./start-background-job-tool-name.ts";

export const jobNeedsOwnerWordsMessage =
  "Code did not start a Background Job, because no message of this request has words that the Owner wrote. Tell the Owner that you start long work only when they ask for it in their own words. Nothing runs.";

export const tooManyRunningJobsMessage = (maxRunningJobs: number) =>
  `Code did not start a Background Job, because ${maxRunningJobs} jobs of the Owner run already, and that is the most. Tell the Owner plainly that you cannot start this work now, because ${maxRunningJobs} jobs run already, and that they can stop one with its Stop button or wait until one ends. Nothing runs.`;

export const jobNotStartedMessage =
  "The Background Job could not be started. Tell the Owner that you could not start the work and that nothing runs.";

interface StartJobServices extends Omit<RecordedToolServices, "eventId"> {
  readonly backgroundJobs: BackgroundJobs["Service"];
  readonly behavior: Pick<BehaviorConfig, "maxRunningBackgroundJobs">;
}

export const startBackgroundJobTool = (
  { backgroundJobs, behavior, progress, redactor }: StartJobServices,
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
      description: `Start a Background Job: long work that runs outside this chat, for example a summary of many Notes or research that takes longer than one reply. ${jobOnlyAbilitiesText} ${browserLookUpFirstRule} ${lookUpScreenshotText} It takes no input. The chat stays free meanwhile.`,
      inputSchema: NoToolInput,
      callClass: "Read",
      failureMessage: jobNotStartedMessage,
      work: () =>
        Option.match(jobStartOf(burst), {
          onNone: () =>
            Effect.fail(new ToolFailed({ message: jobNeedsOwnerWordsMessage })),
          onSome: ({ context, trust }) =>
            backgroundJobs
              .start({
                maxRunningJobs: behavior.maxRunningBackgroundJobs,
                origin: "owner_message",
                startEventId: eventId,
                context,
                trust,
              })
              .pipe(
                Effect.map((jobId) => ({ started: true, jobId })),
                Effect.mapError(
                  (failure) =>
                    new ToolFailed({
                      message:
                        failure._tag === "TooManyRunningJobs"
                          ? tooManyRunningJobsMessage(failure.maxRunningJobs)
                          : jobNotStartedMessage,
                    })
                )
              ),
        }),
    }
  );
