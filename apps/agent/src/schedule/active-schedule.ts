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
  "This Schedule is the daily check-in of a Routine, so the Schedule tools do not change or cancel it, and nothing changed. To stop the Routine, the Owner can undo its setup or forget it.";

const checkInScheduleFailure = new ToolFailed({
  message: checkInScheduleMessage,
  reasonForOwner: "This is the check-in of a Routine",
});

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
      return stored.value.action._tag === "CheckIn"
        ? Effect.fail(checkInScheduleFailure)
        : Effect.succeed(stored.value);
    })
  );
