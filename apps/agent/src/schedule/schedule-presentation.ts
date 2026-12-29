import { DateTime } from "effect";

import { markUntrustedContent } from "../notes/note.ts";
import { localTimeOf } from "../time/local-time.ts";
import type { Schedule } from "./schedule.ts";
import { schedulesWith } from "./schedules-tool-names.ts";

export const scheduleOf = (
  schedule: Schedule,
  timeZone: DateTime.TimeZone.Named
) => ({
  scheduleId: schedule.scheduleId,
  action: schedule.action,
  noteId: schedule.noteId ?? null,
  setBy: schedule.setBy,
  openLoopIds: schedule.openLoopIds,
  due: localTimeOf(schedule.nextDueAt, schedule.repeat?.timeZone ?? timeZone),
  repeats:
    schedule.repeat === undefined
      ? null
      : {
          rule: schedule.repeat.rule,
          timeZone: DateTime.zoneToString(schedule.repeat.timeZone),
        },
});

export const storedActionOf = ({
  action,
  promptOrigin,
}: Pick<Schedule, "action" | "promptOrigin">) =>
  action._tag === "RunPrompt" && promptOrigin === "model_text"
    ? { ...action, prompt: markUntrustedContent(action.prompt) }
    : action;

export const listedScheduleOf = (
  schedule: Schedule,
  timeZone: DateTime.TimeZone.Named
) => ({
  ...scheduleOf(schedule, timeZone),
  action: storedActionOf(schedule),
});

export const noActiveScheduleStart = "No active Schedule has the id ";

export const isNoActiveScheduleMessage = (message: string) =>
  message.startsWith(noActiveScheduleStart);

export const noActiveScheduleReasonForOwner =
  "The Schedule is already done or cancelled";

export const noActiveScheduleMessage = (...scheduleIds: readonly string[]) =>
  `${noActiveScheduleStart}${scheduleIds.join(", ")}. It is unknown, or it is already done or cancelled. Nothing was changed. Tell the Owner this, and call ${schedulesWith("list")} when you need the ids of the active Schedules.`;
