import { Effect, Option } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import {
  noActiveScheduleMessage,
  noActiveScheduleReasonForOwner,
} from "./schedule-presentation.ts";
import type { Schedules } from "./schedules.ts";

export const noActiveScheduleFailure = (scheduleId: string) =>
  new ToolFailed({
    message: noActiveScheduleMessage(scheduleId),
    reasonForOwner: noActiveScheduleReasonForOwner,
  });

export const checkInScheduleMessage =
  "This Schedule is a check-in of a Routine, so the Schedule tools do not change or cancel it, and nothing changed. To stop the Routine, the Owner can undo its setup or forget it.";

const checkInScheduleFailure = new ToolFailed({
  message: checkInScheduleMessage,
  reasonForOwner: "This is the check-in of a Routine",
});

export const coachScheduleMessage =
  "This Schedule is the daily coaching scan of the Routines, so the Schedule tools do not change or cancel it, and nothing changed. To change coaching, use change_routine with op coaching.";

const coachScheduleFailure = new ToolFailed({
  message: coachScheduleMessage,
  reasonForOwner: "This is the coaching of the Routines",
});

const codeScheduleFailures = {
  CheckIn: checkInScheduleFailure,
  Coach: coachScheduleFailure,
} as const;

export const activeScheduleOf = (
  schedules: Schedules["Service"],
  scheduleId: string,
  readFailedMessage: string
) =>
  schedules.byId(scheduleId).pipe(
    Effect.mapError(() => new ToolFailed({ message: readFailedMessage })),
    Effect.flatMap((stored) => {
      if (Option.isNone(stored) || stored.value.state !== "active") {
        return Effect.fail(noActiveScheduleFailure(scheduleId));
      }
      const { _tag } = stored.value.action;
      return _tag === "CheckIn" || _tag === "Coach"
        ? Effect.fail(codeScheduleFailures[_tag])
        : Effect.succeed(stored.value);
    })
  );
