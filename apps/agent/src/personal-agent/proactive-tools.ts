import { makeProposalToolName } from "../approval/proposal-tool-names.ts";
import { fileToolsFor } from "../file/file-tools.ts";
import {
  closeOpenLoopTool,
  closeOpenLoopToolName,
} from "../notes/close-open-loop-tool.ts";
import {
  listLinkedNotesTool,
  listLinkedNotesToolName,
} from "../notes/list-linked-notes-tool.ts";
import {
  listOpenLoopsTool,
  listOpenLoopsToolName,
} from "../notes/list-open-loops-tool.ts";
import {
  searchNotesTool,
  searchNotesToolName,
} from "../notes/search-notes-tool.ts";
import { readPageToolName } from "../page-read/page-read-names.ts";
import { readPageTool } from "../page-read/read-page-tool.ts";
import {
  listSchedulesTool,
  listSchedulesToolName,
} from "../schedule/list-schedules-tool.ts";
import {
  setScheduleTool,
  setScheduleToolName,
} from "../schedule/set-schedule-tool.ts";
import { searchWebTool } from "../web-search/search-web-tool.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import type { OwnerMessageToolServices } from "./owner-message-tool-services.ts";
import { sideSessionProposalTool } from "./owner-message-tools.ts";
import { scheduleToolServicesOf } from "./schedule-tool-services-of.ts";
import { sideSessionMcpTools } from "./side-session-mcp-tools.ts";

export const proactiveTools = (
  eventId: string,
  services: OwnerMessageToolServices
) => {
  const { notes, undos, progress, redactor } = services;
  const scheduleServices = scheduleToolServicesOf(services, "proactive");
  const noteServices = {
    notes,
    ownerTimeZone: scheduleServices.ownerTimeZone,
    undos,
    progress,
    redactor,
  };
  return {
    ...fileToolsFor(
      {
        files: services.files,
        ownerTimeZone: scheduleServices.ownerTimeZone,
        progress,
        redactor,
      },
      eventId
    ),
    [searchNotesToolName]: searchNotesTool(noteServices, eventId),
    [listLinkedNotesToolName]: listLinkedNotesTool(noteServices, eventId),
    [closeOpenLoopToolName]: closeOpenLoopTool(noteServices, eventId),
    [listOpenLoopsToolName]: listOpenLoopsTool(noteServices, eventId),
    [listSchedulesToolName]: listSchedulesTool(scheduleServices, eventId),
    [setScheduleToolName]: setScheduleTool(scheduleServices, eventId),
    [searchWebToolName]: searchWebTool(services, eventId),
    [readPageToolName]: readPageTool(services, eventId),
    ...sideSessionMcpTools(eventId, services),
    [makeProposalToolName]: sideSessionProposalTool(services, eventId),
  };
};
