import { Effect, Option } from "effect";

import { goalsToolName } from "../goal-plan/goals-tool-names.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { routinesWith } from "../routine/routine-tool-names.ts";
import { settingsWith } from "../settings/settings-names.ts";
import {
  noActiveScheduleMessage,
  noActiveScheduleReasonForOwner,
} from "./schedule-presentation.ts";
import type { ScheduleToolServices } from "./schedule-tool-services.ts";
import type { Schedule } from "./schedule.ts";

export const noActiveScheduleFailure = (...scheduleIds: readonly string[]) =>
  new ToolFailed({
    message: noActiveScheduleMessage(...scheduleIds),
    reasonForOwner: noActiveScheduleReasonForOwner,
  });

export const checkInScheduleMessage =
  "This Schedule is a check-in of a Routine, so the Schedule tools do not change or cancel it, and nothing changed. To stop the Routine, the Owner can undo its setup or forget it.";

const checkInScheduleFailure = new ToolFailed({
  message: checkInScheduleMessage,
  reasonForOwner: "This is the check-in of a Routine",
});

export const coachScheduleMessage = `This Schedule is the daily coaching scan of the Routines, so the Schedule tools do not change or cancel it, and nothing changed. To change coaching, use ${routinesWith("coaching")}.`;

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

export const plannedJobScheduleMessage = `This Schedule is a Planned Job of a goal, so the Schedule tools do not change or cancel it, and nothing changed. Use ${goalsToolName} with op change_job or stop_job.`;

const plannedJobScheduleFailure = new ToolFailed({
  message: plannedJobScheduleMessage,
  reasonForOwner: "This is a planned job for a goal",
});

export const firstLookScheduleMessage =
  "This Schedule is the first look at a service that the Owner just connected, so the Schedule tools do not change or cancel it, and nothing changed. It runs once in a moment.";

const firstLookScheduleFailure = new ToolFailed({
  message: firstLookScheduleMessage,
  reasonForOwner: "This is the first look at a service that you connected",
});

export const briefScheduleMessage = `This Schedule is the Brief, which is a fixed part of you, so the Schedule tools do not change or cancel it, and nothing changed. Use ${settingsWith("brief")}: it changes the time or the content, turns the Brief off or on, and sends one extra Brief.`;

const briefScheduleFailure = new ToolFailed({
  message: briefScheduleMessage,
  reasonForOwner: "This is your morning Brief",
});

const codeScheduleFailures = {
  CheckIn: checkInScheduleFailure,
  Coach: coachScheduleFailure,
  NightReview: nightReviewScheduleFailure,
  RunStoredScript: storedScriptScheduleFailure,
  QuietLook: quietLookScheduleFailure,
  PlannedJob: plannedJobScheduleFailure,
  FirstLook: firstLookScheduleFailure,
} as const;

const isCodeSchedule = (
  tag: string
): tag is keyof typeof codeScheduleFailures =>
  Object.hasOwn(codeScheduleFailures, tag);

const refusedInSet = (
  { scheduleId }: Schedule,
  { message, reasonForOwner }: ToolFailed
) =>
  new ToolFailed({
    message: `${message} This is the Schedule with the id ${scheduleId}. To cancel the others, call again without it.`,
    ...(reasonForOwner === undefined ? {} : { reasonForOwner }),
  });

const codeScheduleFailureOf = ({ action: { _tag } }: Schedule) =>
  isCodeSchedule(_tag) ? codeScheduleFailures[_tag] : undefined;

const isActive = ({ state }: Schedule) => state === "active";

type ActiveScheduleServices = Pick<
  ScheduleToolServices,
  "schedules" | "dailyBriefId"
>;

const readFailing =
  (message: string) =>
  <A, E, R>(read: Effect.Effect<A, E, R>) =>
    read.pipe(Effect.mapError(() => new ToolFailed({ message })));

const refusalOf = (schedule: Schedule, briefId: Option.Option<string>) =>
  Option.contains(briefId, schedule.scheduleId)
    ? briefScheduleFailure
    : codeScheduleFailureOf(schedule);

export const activeScheduleOf = Effect.fnUntraced(function* activeScheduleOf(
  { schedules, dailyBriefId }: ActiveScheduleServices,
  scheduleId: string,
  readFailedMessage: string
) {
  const failing = readFailing(readFailedMessage);
  const briefId = yield* dailyBriefId.pipe(failing);
  if (Option.contains(briefId, scheduleId)) {
    return yield* briefScheduleFailure;
  }
  const stored = yield* schedules.byId(scheduleId).pipe(failing);
  if (Option.isNone(stored) || !isActive(stored.value)) {
    return yield* noActiveScheduleFailure(scheduleId);
  }
  const refusal = codeScheduleFailureOf(stored.value);
  return refusal === undefined ? stored.value : yield* refusal;
});

export const activeSchedulesOf = Effect.fnUntraced(function* activeSchedulesOf(
  { schedules, dailyBriefId }: ActiveScheduleServices,
  scheduleIds: readonly string[],
  readFailedMessage: string
) {
  const failing = readFailing(readFailedMessage);
  const briefId = yield* dailyBriefId.pipe(failing);
  const stored = (yield* Effect.forEach(scheduleIds, schedules.byId).pipe(
    failing
  )).flatMap(Option.toArray);
  const found = stored.filter(
    (schedule) =>
      isActive(schedule) || Option.contains(briefId, schedule.scheduleId)
  );
  const missing = scheduleIds.filter(
    (scheduleId) =>
      !found.some((schedule) => schedule.scheduleId === scheduleId)
  );
  if (missing.length > 0) {
    return yield* noActiveScheduleFailure(...missing);
  }
  for (const schedule of found) {
    const refusal = refusalOf(schedule, briefId);
    if (refusal !== undefined) {
      return yield* scheduleIds.length === 1
        ? refusal
        : refusedInSet(schedule, refusal);
    }
  }
  return found;
});
