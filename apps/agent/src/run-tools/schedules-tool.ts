import { cancelScheduleTool } from "../schedule/cancel-schedule-tool.ts";
import { changeScheduleTool } from "../schedule/change-schedule-tool.ts";
import { listSchedulesTool } from "../schedule/list-schedules-tool.ts";
import { schedulesToolName } from "../schedule/schedules-tool-names.ts";
import type { ScheduleOp } from "../schedule/schedules-tool-names.ts";
import { setScheduleTool } from "../schedule/set-schedule-tool.ts";
import { scheduleServicesOf } from "./run-services.ts";
import type { JoinedToolDeclaration } from "./tool-declaration.ts";

export const schedulesTool: JoinedToolDeclaration<ScheduleOp> = {
  name: schedulesToolName,
  about:
    "The active Schedules: the Reminders and Scheduled Tasks of the Owner, and your own follow-ups. Give each time as the local time of the Owner, and never compute a UTC offset. Tell the Owner the local weekday, date, and time from the result, and how it repeats.",
  ability: {
    group: "Schedules",
    core: true,
  },
  operations: [
    {
      op: "list",
      hint: "List the active Schedules with their times.",
      facts: { reads: ["Schedules"], changes: [] },
      offerable: true,
      make: (run) => listSchedulesTool(scheduleServicesOf(run), run.eventId),
    },
    {
      op: "set",
      hint: "Set a Reminder, a Scheduled Task, or a follow-up, once or repeating daily, weekly, or monthly.",
      facts: { reads: [], changes: ["new Schedules"] },
      offerable: true,
      make: (run) => setScheduleTool(scheduleServicesOf(run), run.eventId),
    },
    {
      op: "change",
      hint: "Move or reword a Schedule.",
      facts: {
        reads: ["Schedules"],
        changes: ["kept Schedules"],
        needsOwner: "in the chat",
      },
      offerable: true,
      make: (run) => changeScheduleTool(scheduleServicesOf(run), run.eventId),
    },
    {
      op: "cancel",
      hint: "Cancel Schedules.",
      facts: {
        reads: ["Schedules"],
        changes: ["kept Schedules"],
        needsOwner: "in the chat",
      },
      offerable: true,
      make: (run) => cancelScheduleTool(scheduleServicesOf(run), run.eventId),
    },
  ],
};
