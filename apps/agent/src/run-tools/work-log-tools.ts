import { logWorkTool } from "../work-log/log-work-tool.ts";
import { readWorkLogTool } from "../work-log/read-work-log-tool.ts";
import { workLogChatTool } from "../work-log/work-log-chat-tool.ts";
import {
  logWorkToolName,
  readWorkLogToolName,
  workLogToolName,
} from "../work-log/work-log-values.ts";
import { ownerTimeZoneOf } from "./run-services.ts";
import { workLogRunOf } from "./tool-declaration.ts";
import type { ToolDeclaration, ToolRun } from "./tool-declaration.ts";

const workLogServicesOf = ({ services, eventId }: ToolRun) => ({
  ...services,
  eventId,
  ownerTimeZone: ownerTimeZoneOf(services),
});

const chatToolOf = (run: ToolRun) =>
  workLogChatTool(workLogServicesOf(run), run.burst);

export const workLogTools: readonly ToolDeclaration[] = [
  {
    name: workLogToolName,
    facts: {
      reads: ["Work Logs"],
      changes: ["Work Logs"],
      needsOwner: "wrote a message",
    },
    make: chatToolOf,
  },
  {
    name: workLogToolName,
    facts: {
      reads: ["Work Logs"],
      changes: ["Work Logs"],
      needsOwner: "tapped a card",
    },
    make: chatToolOf,
  },
  {
    name: readWorkLogToolName,
    facts: { reads: [], changes: [], needsWorkLog: true },
    make: (run) => readWorkLogTool(workLogServicesOf(run), workLogRunOf(run)),
  },
  {
    name: logWorkToolName,
    facts: { reads: [], changes: [], needsWorkLog: true },
    make: (run) => logWorkTool(workLogServicesOf(run), workLogRunOf(run)),
  },
];
