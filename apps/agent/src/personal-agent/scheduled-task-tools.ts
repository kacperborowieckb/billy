import {
  listLinkedNotesTool,
  listLinkedNotesToolName,
} from "../notes/list-linked-notes-tool.ts";
import {
  searchNotesTool,
  searchNotesToolName,
} from "../notes/search-notes-tool.ts";
import {
  listSchedulesTool,
  listSchedulesToolName,
} from "../schedule/list-schedules-tool.ts";
import { searchWebTool } from "../web-search/search-web-tool.ts";
import { searchWebToolName } from "../web-search/web-search-names.ts";
import { scheduleToolServicesOf } from "./owner-message-tools.ts";
import type { OwnerMessageToolServices } from "./owner-message-tools.ts";
import { sideSessionMcpTools } from "./side-session-mcp-tools.ts";

export type ScheduledTaskToolServices = Omit<
  OwnerMessageToolServices,
  "profile"
>;

export const scheduledTaskTools = (
  eventId: string,
  services: ScheduledTaskToolServices
) => {
  const { notes, progress, redactor } = services;
  const scheduleServices = scheduleToolServicesOf(services, "owner-message");
  const noteServices = {
    notes,
    ownerTimeZone: scheduleServices.ownerTimeZone,
    progress,
    redactor,
  };
  return {
    [searchNotesToolName]: searchNotesTool(noteServices, eventId),
    [listLinkedNotesToolName]: listLinkedNotesTool(noteServices, eventId),
    [listSchedulesToolName]: listSchedulesTool(scheduleServices, eventId),
    [searchWebToolName]: searchWebTool(services, eventId),
    ...sideSessionMcpTools(eventId, services),
  };
};
