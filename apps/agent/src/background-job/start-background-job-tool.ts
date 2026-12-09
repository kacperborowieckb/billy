import { Effect, Option } from "effect";

import { NoToolInput, ToolFailed } from "../model-gateway/agent-tool.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import type { BackgroundJobs } from "./background-jobs.ts";
import { jobStartOf } from "./job-start.ts";
import { startBackgroundJobToolName } from "./start-background-job-tool-name.ts";

export const jobNeedsOwnerWordsMessage =
  "Code did not start a Background Job, because no message of this request has words that the Owner wrote. Tell the Owner that you start long work only when they ask for it in their own words. Nothing runs.";

export const jobNotStartedMessage =
  "The Background Job could not be started. Tell the Owner that you could not start the work and that nothing runs.";

interface StartJobServices extends Omit<RecordedToolServices, "eventId"> {
  readonly backgroundJobs: BackgroundJobs["Service"];
}

export const startBackgroundJobTool = (
  { backgroundJobs, progress, redactor }: StartJobServices,
  burst: Burst,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: startBackgroundJobToolName,
      description:
        "Start a Background Job: long work that runs outside this chat in many steps, for example a summary of many Notes or research that takes longer than one reply. Call it only when the Owner asks for such work in this request. It takes no input: code takes the goal from the Owner's own messages of this request. The job sends its result to the Owner as one message when it is done, and the chat stays free meanwhile. After the call, reply in one or two short sentences: say what you will do and that the result comes as a message. Show no plan and no cost.",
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
                origin: "owner_message",
                startEventId: eventId,
                context,
                trust,
              })
              .pipe(
                Effect.map((jobId) => ({ started: true, jobId })),
                Effect.mapError(
                  () => new ToolFailed({ message: jobNotStartedMessage })
                )
              ),
        }),
    }
  );
