import { quoted } from "../approval/approval-summary.ts";
import { localDueTimeText, recurrenceText } from "../time/local-time-text.ts";
import type { RecurrenceRule } from "../time/recurrence-rule.ts";
import type { ScheduleAction } from "./schedule-action.ts";
import type { Schedule } from "./schedule.ts";

export const scheduleKindOf = ({ _tag }: ScheduleAction) => {
  switch (_tag) {
    case "SendText": {
      return "Reminder";
    }
    case "RunPrompt": {
      return "Scheduled Task";
    }
    case "CheckIn": {
      return "Check-in";
    }
    case "Coach": {
      return "Coaching";
    }
    case "NightReview": {
      return "Night Review";
    }
    case "RunStoredScript": {
      return "Stored Script";
    }
    case "QuietLook": {
      return "Quiet Look";
    }
    case "PlannedJob": {
      return "Planned Job";
    }
    case "FirstLook": {
      return "First look";
    }
    default: {
      return _tag satisfies never;
    }
  }
};

export const scheduleActionText = (action: ScheduleAction) => {
  switch (action._tag) {
    case "SendText": {
      return `Reminder ${quoted(action.text)}`;
    }
    case "RunPrompt": {
      return `Scheduled Task ${quoted(action.prompt)}`;
    }
    case "CheckIn": {
      return `Check-in of Routine ${action.routineId}`;
    }
    case "Coach": {
      return "Coaching scan of the Routines";
    }
    case "NightReview": {
      return "Night Review of your memory";
    }
    case "RunStoredScript": {
      return `Stored Script ${action.storedScriptId}`;
    }
    case "QuietLook": {
      return "Quiet Look at your goals";
    }
    case "PlannedJob": {
      return "Planned Job for a goal";
    }
    case "FirstLook": {
      return "First look at a service that you connected";
    }
    default: {
      return action satisfies never;
    }
  }
};

export interface ScheduleDueInput {
  readonly localDueTime?: string | undefined;
  readonly repeat?: RecurrenceRule | undefined;
}

export const scheduleDueText = ({ localDueTime, repeat }: ScheduleDueInput) =>
  [
    ...(localDueTime === undefined ? [] : [localDueTimeText(localDueTime)]),
    ...(repeat === undefined ? [] : [recurrenceText(repeat)]),
  ].join(", ");

export const storedScheduleText = ({ action }: Schedule) =>
  scheduleActionText(action);
