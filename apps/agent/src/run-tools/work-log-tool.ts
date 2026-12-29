import { logWorkTool } from "../work-log/log-work-tool.ts";
import { readWorkLogTool } from "../work-log/read-work-log-tool.ts";
import {
  correctWorkLogTool,
  deleteFromWorkLogTool,
  listWorkLogTool,
} from "../work-log/work-log-chat-tools.ts";
import { workLogToolName } from "../work-log/work-log-tool-names.ts";
import type { WorkLogOp } from "../work-log/work-log-tool-names.ts";
import { ownerTimeZoneOf } from "./run-services.ts";
import { workLogRunOf } from "./tool-declaration.ts";
import type {
  JoinedToolDeclaration,
  OperationDeclaration,
  ToolRun,
} from "./tool-declaration.ts";
import type { ToolFacts } from "./tool-facts.ts";

const workLogServicesOf = ({ services, eventId }: ToolRun) => ({
  ...services,
  eventId,
  ownerTimeZone: ownerTimeZoneOf(services),
});

const inTheReplyOrAfterItsTap = (
  operation: OperationDeclaration<WorkLogOp>
): readonly OperationDeclaration<WorkLogOp>[] =>
  (["wrote a message", "tapped a card"] as const).map((needsOwner) => ({
    ...operation,
    facts: { ...operation.facts, needsOwner },
  }));

const factsOfRunWithWorkLog: ToolFacts = {
  reads: [],
  changes: [],
  needsWorkLog: true,
};

export const workLogTool: JoinedToolDeclaration<WorkLogOp> = {
  name: workLogToolName,
  about:
    "The Work Log: what each run of repeated work, such as a Scheduled Task or a watch, did, found, and left for the next run.",
  ability: { group: "Work Logs" },
  operations: [
    ...inTheReplyOrAfterItsTap({
      op: "list",
      hint: "Show what repeated work found.",
      facts: { reads: ["Work Logs"], changes: [] },
      make: (run) => listWorkLogTool(workLogServicesOf(run)),
    }),
    ...inTheReplyOrAfterItsTap({
      op: "correct",
      hint: "Correct an entry of a Work Log.",
      facts: { reads: ["Work Logs"], changes: ["Work Logs"] },
      make: (run) => correctWorkLogTool(workLogServicesOf(run), run.burst),
    }),
    ...inTheReplyOrAfterItsTap({
      op: "delete",
      hint: "Delete entries of a Work Log.",
      facts: { reads: ["Work Logs"], changes: ["Work Logs"] },
      make: (run) => deleteFromWorkLogTool(workLogServicesOf(run)),
    }),
    {
      op: "read",
      hint: "Read what earlier runs recorded.",
      facts: factsOfRunWithWorkLog,
      make: (run) => readWorkLogTool(workLogServicesOf(run), workLogRunOf(run)),
    },
    {
      op: "add",
      hint: "Record what this run did and found.",
      facts: factsOfRunWithWorkLog,
      make: (run) => logWorkTool(workLogServicesOf(run), workLogRunOf(run)),
    },
  ],
};
