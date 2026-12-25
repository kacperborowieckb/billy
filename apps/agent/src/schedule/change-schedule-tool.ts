import { DateTime, Effect, Option, Schema } from "effect";

import { targetArguments } from "../approval/deciding-values.ts";
import { scheduleRecordKey } from "../approval/record-keys.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { changing } from "../receipt/tool-change.ts";
import { setTimeZoneCall } from "../settings/settings-names.ts";
import {
  localDueTimeFormat,
  LocalDueTimeSchema,
} from "../time/local-due-time.ts";
import { RecurrenceRuleSchema } from "../time/recurrence-rule.ts";
import {
  activeScheduleOf,
  noActiveScheduleFailure,
} from "./active-schedule.ts";
import { refuseAtScheduledTaskLimit } from "./active-scheduled-task-limit-reached.ts";
import { ScheduleActionInputSchema } from "./schedule-action-input.ts";
import {
  scheduleActionArguments,
  scheduleDueArguments,
} from "./schedule-deciding-values.ts";
import { resolveScheduleDue } from "./schedule-due.ts";
import { sameScheduleFields } from "./schedule-edits.ts";
import {
  isNoActiveScheduleMessage,
  listedScheduleOf,
  scheduleOf,
} from "./schedule-presentation.ts";
import { scheduleRecordsOf } from "./schedule-records.ts";
import { requireRoomForScheduledTask } from "./schedule-room.ts";
import {
  scheduleActionText,
  scheduleDueText,
  storedScheduleText,
} from "./schedule-summary.ts";
import { scheduleTargetText, spokenSchedule } from "./schedule-target-label.ts";
import { scheduleTargetState } from "./schedule-target-state.ts";
import type { ScheduleToolServices } from "./schedule-tool-services.ts";

export const changeScheduleToolName = "change_schedule";

export const scheduleNotChangedMessage =
  "The Schedule was not changed. Tell the Owner that you could not change it.";

export const nothingToChangeMessage =
  "Neither a new Action, a new local due time, nor a new repeat rule was given, so nothing was changed. Ask the Owner what to change.";

export const newDueAndRepeatGivenMessage = `Both a new local due time and a new repeat rule were given, so the Schedule was not changed. Give only one of them and call ${changeScheduleToolName} again.`;

export const noTimeZoneForChangeMessage = `The time zone of the Owner is not known, so the Schedule was not changed. Ask the Owner where they live or for their time zone, call ${setTimeZoneCall}, and then change the Schedule.`;

export const invalidNewDueTimeMessage = `The new due time is not a real local date and time in the form ${localDueTimeFormat}. The Schedule was not changed. Check the date and call ${changeScheduleToolName} again.`;

export const newDueTimeInThePastMessage =
  "The new due time is in the past, so the Schedule was not changed. Tell the Owner that the time has passed and ask for a time in the future.";

const ChangeScheduleInput = Schema.Struct({
  scheduleId: Schema.String.pipe(
    Schema.annotate({
      description:
        "The id of the active Schedule to change, from list_schedules or set_schedule.",
    })
  ),
  action: Schema.optionalKey(
    ScheduleActionInputSchema.pipe(
      Schema.annotate({
        description:
          "The new Action, for example the new text of a SendText Schedule, the new prompt of a RunPrompt Schedule, or the other kind of Action. Leave it out to keep the old Action.",
      })
    )
  ),
  localDueTime: Schema.optionalKey(
    LocalDueTimeSchema.pipe(
      Schema.annotate({
        description: `The new local date and time of the Owner when the Schedule is due once, as ${localDueTimeFormat} with no time zone or offset. A repeating Schedule becomes a one-time Schedule. Leave it out to keep the old time. Work it out from the current local time that you were given.`,
      })
    )
  ),
  repeat: Schema.optionalKey(
    RecurrenceRuleSchema.pipe(
      Schema.annotate({
        description:
          "The new repeat rule in the local time of the Owner. A one-time Schedule becomes a repeating Schedule. Leave it out to keep the old time or rule.",
      })
    )
  ),
});

const resolveChange = ({
  schedules,
  dailyBriefId,
  ownerTimeZone,
  maxActiveScheduledTasks,
}: ScheduleToolServices) =>
  Effect.fnUntraced(function* resolveChangeEffect({
    scheduleId,
    action,
    localDueTime,
    repeat,
  }: typeof ChangeScheduleInput.Type) {
    if (
      action === undefined &&
      localDueTime === undefined &&
      repeat === undefined
    ) {
      return yield* new ToolFailed({ message: nothingToChangeMessage });
    }
    const timeZone = yield* ownerTimeZone;
    if (Option.isNone(timeZone)) {
      return yield* new ToolFailed({
        message: noTimeZoneForChangeMessage,
      });
    }
    const due = yield* resolveScheduleDue(
      { localDueTime, repeat },
      timeZone.value,
      {
        bothGiven: newDueAndRepeatGivenMessage,
        invalidLocalDueTime: invalidNewDueTimeMessage,
        localDueTimeInThePast: newDueTimeInThePastMessage,
      }
    );
    const schedule = yield* activeScheduleOf(
      { schedules, dailyBriefId },
      scheduleId,
      scheduleNotChangedMessage
    );
    if (action?._tag === "RunPrompt" && schedule.action._tag !== "RunPrompt") {
      yield* requireRoomForScheduledTask(
        schedules,
        maxActiveScheduledTasks,
        scheduleNotChangedMessage
      );
    }
    return {
      schedule,
      action,
      due,
      timeZone: timeZone.value,
      now: yield* DateTime.now,
      dueText: scheduleDueText({ localDueTime, repeat }),
    };
  });

export const changeScheduleTool = (
  services: ScheduleToolServices,
  eventId: string
) => {
  const { schedules, undos, progress, redactor, maxActiveScheduledTasks } =
    services;
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: changeScheduleToolName,
      change: changing("change to a Schedule"),
      callClass: "Undoable",
      undoable: () => true,
      fixTarget: {
        keyOf: ({ scheduleId }) => scheduleId,
        isMiss: isNoActiveScheduleMessage,
      },
      recordsOf: ({ scheduleId }) => [scheduleRecordKey(scheduleId)],
      storesStandingInstruction: ({ action }) =>
        action?._tag === "RunPrompt" ? { texts: [action.prompt] } : undefined,
      resolve: resolveChange(services),
      decidingValues: ({ scheduleId, action, localDueTime, repeat }) =>
        scheduleRecordsOf(schedules).pipe(
          Effect.map((records) => [
            ...targetArguments("scheduleId", [scheduleId], records),
            ...scheduleActionArguments(action),
            ...scheduleDueArguments({ localDueTime, repeat }),
          ])
        ),
      targetState: ({ schedule }) => scheduleTargetState(schedule),
      targetLabel: ({ schedule, action, due, timeZone, now }) => {
        const earlier = {
          action: schedule.action,
          dueAt: schedule.nextDueAt,
          timeZone: schedule.repeat?.timeZone ?? timeZone,
        };
        const later = {
          action: action ?? schedule.action,
          ...Option.match(due, {
            onNone: () => ({
              dueAt: earlier.dueAt,
              timeZone: earlier.timeZone,
            }),
            onSome: ({ dueAt, repeat: next }) => ({
              dueAt,
              timeZone: next?.timeZone ?? timeZone,
            }),
          }),
        };
        const verb = action === undefined ? "move" : "change";
        return {
          ran: `change to ${scheduleTargetText(later)}`,
          notRun: `change to ${scheduleTargetText(earlier)}`,
          spoken: {
            ran: spokenSchedule(verb, later, now),
            notRun: spokenSchedule(verb, earlier, now),
          },
        };
      },
      approvalSummary: ({ schedule, action, dueText }) => {
        const changes = [
          ...(action === undefined ? [] : [`to ${scheduleActionText(action)}`]),
          ...(dueText === "" ? [] : [`due ${dueText}`]),
        ];
        return `Change ${storedScheduleText(schedule)} ${changes.join(", ")}`;
      },
      ability: {
        group: "Schedules",
        hint: "Move or reword a Schedule.",
      },
      description:
        "Change the Action, the local due time or the repeat rule, or both the Action and one of those, of an active Schedule of the Owner. The Action can change between SendText and RunPrompt, or keep its kind with new text or a new prompt. Give a new prompt in exactly the words of the Owner's message, because code refuses other words. The Schedule fires at the new time and not at the old time. Fails with a message, and changes nothing, in these cases. No active Schedule has the id. The time zone is not known. The new time is in the past or is not real. The change would make a new Scheduled Task, and the limit of active Scheduled Tasks is reached. Give the Owner the local date, weekday, and time that it returns.",
      inputSchema: ChangeScheduleInput,
      failureMessage: scheduleNotChangedMessage,
      work: Effect.fnUntraced(function* changeActiveEffect(
        { schedule, action, due, timeZone },
        { toolCallId }
      ) {
        const earlier = yield* schedules.storedFieldsOf(schedule.scheduleId);
        const result = yield* schedules
          .change({
            scheduleId: schedule.scheduleId,
            action,
            dueAt: due.pipe(
              Option.map(({ dueAt }) => dueAt),
              Option.getOrUndefined
            ),
            repeat: due.pipe(
              Option.flatMap(({ repeat: next }) => Option.fromNullishOr(next)),
              Option.getOrUndefined
            ),
            eventId,
            activeScheduledTaskLimit: maxActiveScheduledTasks,
          })
          .pipe(refuseAtScheduledTaskLimit);
        if (result._tag === "None") {
          return yield* noActiveScheduleFailure(schedule.scheduleId);
        }
        const after = yield* schedules.storedFieldsOf(schedule.scheduleId);
        if (
          Option.isSome(earlier) &&
          Option.isSome(after) &&
          !sameScheduleFields(earlier.value.fields, after.value.fields)
        ) {
          yield* undos
            .record({
              eventId,
              toolCallId,
              inverse: {
                _tag: "RestoreScheduleEdit",
                scheduleId: schedule.scheduleId,
                earlier: earlier.value.fields,
                after: after.value.fields,
                changedAt: after.value.changedAt,
              },
            })
            .pipe(Effect.orDie);
        }
        return {
          ...(action === undefined ? listedScheduleOf : scheduleOf)(
            result.value,
            timeZone
          ),
          timeZone: DateTime.zoneToString(timeZone),
        };
      }),
    }
  );
};
