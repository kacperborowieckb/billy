import type { ToolApprovalStatus } from "ai";
import { Effect } from "effect";

import type { TurnTrust } from "../approval/turn-trust.ts";
import { toolNamed } from "../model-gateway/agent-tool.ts";
import type { AgentTools } from "../model-gateway/agent-tool.ts";
import { inProcessToolHost } from "../model-gateway/in-process-tool-host.ts";
import { ToolFailed } from "../model-gateway/tool-failed.ts";
import type { NamedInput, ToolHost } from "../model-gateway/tool-host.ts";
import {
  listLinkedNotesTool,
  listLinkedNotesToolName,
} from "../notes/list-linked-notes-tool.ts";
import {
  listOpenLoopsTool,
  listOpenLoopsToolName,
} from "../notes/list-open-loops-tool.ts";
import type { NoteToolServices } from "../notes/note-tool-services.ts";
import {
  searchNotesTool,
  searchNotesToolName,
} from "../notes/search-notes-tool.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import { readPageTool } from "../page-read/read-page-tool.ts";
import type { OwnerMessageToolServices } from "../personal-agent/owner-message-tool-services.ts";
import { scheduleToolServicesOf } from "../personal-agent/schedule-tool-services-of.ts";
import { sideSessionMcpTools } from "../personal-agent/side-session-mcp-tools.ts";
import { searchWebTool } from "../web-search/search-web-tool.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";

export const lookOnlyReadsReason =
  "A Quiet Look only reads, so code refused this call. Put a draft in the result instead.";

interface LookToolScope {
  readonly eventId: string;
  readonly usesWeb: boolean;
}

export const lookToolsOf = (
  services: OwnerMessageToolServices,
  { eventId, usesWeb }: LookToolScope
): AgentTools => {
  const { notes, undos, progress, redactor } = services;
  const noteServices: NoteToolServices = {
    notes,
    undos,
    progress,
    redactor,
    ownerTimeZone: scheduleToolServicesOf(services, "proactive").ownerTimeZone,
  };
  return {
    [searchNotesToolName]: searchNotesTool(noteServices, eventId),
    [listLinkedNotesToolName]: listLinkedNotesTool(noteServices, eventId),
    [listOpenLoopsToolName]: listOpenLoopsTool(noteServices, eventId),
    ...sideSessionMcpTools(eventId, services),
    ...(usesWeb
      ? {
          [searchWebToolName]: searchWebTool(services, eventId),
          [readPageToolName]: readPageTool(services, eventId, "Deny"),
        }
      : {}),
  };
};

const refusedStatus: ToolApprovalStatus = {
  type: "denied",
  reason: lookOnlyReadsReason,
};

const onlyReading = (host: ToolHost, tools: AgentTools): ToolHost => {
  const reads = ({ toolName, input }: NamedInput) =>
    toolNamed(tools, toolName)?.callClassOf(input) === "Read";
  return {
    ...host,
    approvalStatusOf: (call) =>
      reads(call) ? host.approvalStatusOf(call) : Effect.succeed(refusedStatus),
    run: (call) =>
      reads(call)
        ? host.run(call)
        : Effect.fail(new ToolFailed({ message: lookOnlyReadsReason })),
  };
};

export const lookToolHost = ({
  tools,
  trust,
  deadlineAtMillis,
}: {
  readonly tools: AgentTools;
  readonly trust: TurnTrust;
  readonly deadlineAtMillis: number;
}) =>
  onlyReading(
    inProcessToolHost({
      tools,
      turnGate: { trust, approvalMode: "Unavailable" },
      deadlineAtMillis,
    }),
    tools
  );
