import { backgroundJobsToolName } from "../background-job/background-jobs-tool-names.ts";
import type { BackgroundJobOp } from "../background-job/background-jobs-tool-names.ts";
import { listBackgroundJobsTool } from "../background-job/list-background-jobs-tool.ts";
import { messageBackgroundJobTool } from "../background-job/message-background-job-tool.ts";
import { showCurrentScreenTool } from "../background-job/show-current-screen-tool.ts";
import { stopBackgroundJobTool } from "../background-job/stop-background-job-tool.ts";
import { ownerTimeZoneOf } from "./run-services.ts";
import { justWrittenBurstOf } from "./tool-declaration.ts";
import type { JoinedToolDeclaration } from "./tool-declaration.ts";

export const backgroundJobsTool: JoinedToolDeclaration<BackgroundJobOp> = {
  name: backgroundJobsToolName,
  about: "The Background Jobs that run now.",
  ability: { group: "Background Jobs" },
  operations: [
    {
      op: "list",
      hint: "List what runs in the background.",
      facts: {
        reads: ["Background Jobs"],
        changes: [],
        needsOwner: "wrote a message",
      },
      make: ({ services, eventId }) =>
        listBackgroundJobsTool({
          ...services,
          ownerTimeZone: ownerTimeZoneOf(services),
          eventId,
        }),
    },
    {
      op: "message",
      hint: "Pass the words of the Owner to a running job.",
      facts: {
        reads: ["Background Jobs"],
        changes: [],
        needsOwner: "wrote a message",
        startsWork: true,
      },
      make: (run) =>
        messageBackgroundJobTool(
          run.services,
          justWrittenBurstOf(run),
          run.eventId
        ),
    },
    {
      op: "stop",
      hint: 'Stop a running job when the Owner says so in words, such as "stop that".',
      facts: {
        reads: ["Background Jobs"],
        changes: ["Background Jobs"],
        needsOwner: "in the chat",
      },
      make: ({ services, eventId, burst }) =>
        stopBackgroundJobTool({
          ...services,
          burst,
          ownerTimeZone: ownerTimeZoneOf(services),
          eventId,
          stopJob: (jobId, stoppedBy) =>
            services.stopJob(services.behavior, jobId, stoppedBy),
        }),
    },
    {
      op: "show_screen",
      hint: "Show the browser screen of a running job.",
      facts: {
        reads: ["Background Jobs"],
        changes: [],
        needsOwner: "wrote a message",
      },
      make: ({ services, eventId }) =>
        showCurrentScreenTool({
          ...services,
          ownerTimeZone: ownerTimeZoneOf(services),
          eventId,
        }),
    },
  ],
};
