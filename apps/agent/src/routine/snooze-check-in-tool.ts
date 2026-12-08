import { DateTime, Effect, Option, Schema } from "effect";

import { targetArguments, valueArgument } from "../approval/deciding-values.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { RecordedToolServices } from "../personal-agent/recorded-tool.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import type { Schedules } from "../schedule/schedules.ts";
import { nextOccurrence } from "../time/next-occurrence.ts";
import { onlyFromTapMessage } from "./answer-check-in-tool.ts";
import {
  addDays,
  localPeriodOf,
  loggedPeriodOf,
  PeriodSchema,
  periodText,
} from "./routine-period.ts";
import { routineRecordsOf } from "./routine-records.ts";
import { snoozeCheckInToolName } from "./routine-tool-names.ts";
import type { Routines } from "./routines.ts";

export { snoozeCheckInToolName };

export const checkInSnoozes = ["later", "tomorrow"] as const;

export type CheckInSnooze = (typeof checkInSnoozes)[number];

export const checkInLaterHours = 2;

export const SnoozeCheckInInput = Schema.Struct({
  routineId: Schema.String,
  routineVersion: Schema.Int,
  routineName: Schema.String,
  checkInTime: Schema.String,
  period: PeriodSchema,
  snooze: Schema.Literals(checkInSnoozes),
});

export type SnoozeCheckInCall = typeof SnoozeCheckInInput.Type;

export const snoozeWhenText = ({
  snooze,
  checkInTime,
}: Pick<SnoozeCheckInCall, "snooze" | "checkInTime">) =>
  snooze === "later"
    ? `in ${checkInLaterHours} hours`
    : `tomorrow at ${checkInTime}`;

export const snoozeLineOf = ({
  routineName,
  period,
  snooze,
  checkInTime,
}: SnoozeCheckInCall) =>
  `${routineName}, ${periodText(period)}: ask again ${snoozeWhenText({ snooze, checkInTime })}`;

export const checkInNotSnoozedMessage = "The check-in was not moved.";

export interface SnoozeCheckInServices extends RecordedToolServices {
  readonly routines: Routines["Service"];
  readonly schedules: Schedules["Service"];
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone.Named>>;
}

export const tomorrowAt = (
  time: string,
  now: DateTime.Utc,
  timeZone: DateTime.TimeZone
) => {
  const rule = { _tag: "Daily" as const, time };
  const tomorrow = addDays(loggedPeriodOf(now, timeZone), 1);
  let next = nextOccurrence(rule, now, timeZone);
  while (localPeriodOf(next, timeZone) < tomorrow) {
    next = nextOccurrence(rule, next, timeZone);
  }
  return next;
};

export const snoozeCheckInTool = ({
  routines,
  schedules,
  ownerTimeZone,
  ...recording
}: SnoozeCheckInServices) =>
  recordedTool(recording, {
    name: snoozeCheckInToolName,
    callClass: "Undoable",
    change: changing("change to a Schedule"),
    resolve: (input: SnoozeCheckInCall) => Effect.succeed(input),
    decidingValues: ({ routineId, snooze }) =>
      routineRecordsOf(routines).pipe(
        Effect.map((records) => [
          ...targetArguments("routineId", [routineId], records),
          ...valueArgument("snooze", SnoozeCheckInInput.fields.snooze, snooze),
        ])
      ),
    approvalSummary: snoozeLineOf,
    targetLabel: ({ routineName }) => ({
      ran: `change to the check-in of ${targetTitle(routineName)}`,
    }),
    description: "Ask a tapped check-in again later, for the same period.",
    inputSchema: SnoozeCheckInInput,
    failureMessage: checkInNotSnoozedMessage,
    work: Effect.fnUntraced(function* snoozeCheckInEffect(
      { routineId, routineVersion, period, snooze },
      { ownerApproval }
    ) {
      if (ownerApproval === undefined) {
        return yield* new ToolFailed({ message: onlyFromTapMessage });
      }
      const routine = yield* routines.byId(routineId);
      if (Option.isNone(routine)) {
        return yield* new ToolFailed({
          message: checkInNotSnoozedMessage,
          reasonForOwner: "The Routine is gone",
        });
      }
      if (routine.value.version !== routineVersion) {
        return yield* new ToolFailed({
          message: checkInNotSnoozedMessage,
          reasonForOwner: "The Routine changed after this check-in was sent",
        });
      }
      const timeZone = yield* ownerTimeZone;
      if (Option.isNone(timeZone)) {
        return yield* new ToolFailed({
          message: checkInNotSnoozedMessage,
          reasonForOwner: "Your time zone is not known",
        });
      }
      const now = yield* DateTime.now;
      const dueAt =
        snooze === "later"
          ? DateTime.add(now, { hours: checkInLaterHours })
          : tomorrowAt(routine.value.checkIn.time, now, timeZone.value);
      const { schedule } = yield* schedules.set({
        action: { _tag: "CheckIn", routineId, period },
        setBy: "owner",
        dueAt,
        sourceEventId: ownerApproval.questionTurn.turnEventId,
      });
      return {
        scheduleId: schedule.scheduleId,
        dueAt: DateTime.formatIso(dueAt),
      };
    }),
  });
