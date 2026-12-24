import { Effect, Option } from "effect";

import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { plannedJobsToolName } from "../planned-job/planned-job-values.ts";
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

export const nightReviewScheduleMessage =
  "This Schedule is the Night Review, in which Billy tidies its own memory, so the Schedule tools do not change or cancel it, and nothing changed.";

const nightReviewScheduleFailure = new ToolFailed({
  message: nightReviewScheduleMessage,
  reasonForOwner: "This is the Night Review of your memory",
});

export const storedScriptScheduleMessage =
  "This Schedule runs a Stored Script, so the Schedule tools do not change or cancel it, and nothing changed. Use stored_scripts with change, pause, or stop.";

const storedScriptScheduleFailure = new ToolFailed({
  message: storedScriptScheduleMessage,
  reasonForOwner: "This runs a Stored Script",
});

export const quietLookScheduleMessage =
  "This Schedule is a Quiet Look at the goals, so the Schedule tools do not change or cancel it, and nothing changed. To stop the looks for a goal, pause or end its Goal Plan.";

const quietLookScheduleFailure = new ToolFailed({
  message: quietLookScheduleMessage,
  reasonForOwner: "This is a Quiet Look at your goals",
});

export const plannedJobScheduleMessage = `This Schedule is a Planned Job of a goal, so the Schedule tools do not change or cancel it, and nothing changed. Use ${plannedJobsToolName} with op change or stop.`;

const plannedJobScheduleFailure = new ToolFailed({
  message: plannedJobScheduleMessage,
  reasonForOwner: "This is a planned job for a goal",
});

const codeScheduleFailures = {
  CheckIn: checkInScheduleFailure,
  Coach: coachScheduleFailure,
  NightReview: nightReviewScheduleFailure,
  RunStoredScript: storedScriptScheduleFailure,
  QuietLook: quietLookScheduleFailure,
  PlannedJob: plannedJobScheduleFailure,
} as const;

const isCodeSchedule = (
  tag: string
): tag is keyof typeof codeScheduleFailures =>
  Object.hasOwn(codeScheduleFailures, tag);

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
      return isCodeSchedule(_tag)
        ? Effect.fail(codeScheduleFailures[_tag])
        : Effect.succeed(stored.value);
    })
  );
