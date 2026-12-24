import { DateTime, Effect, Option, Schema } from "effect";

import { targetArguments } from "../approval/deciding-values.ts";
import { scheduleRecordKey } from "../approval/record-keys.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { quotedInLine } from "../receipt/quoted-in-line.ts";
import { sameTarget } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import type { DoneItem } from "../receipt/tool-change.ts";
import { shortLocalTimeOf } from "../time/local-time.ts";
import {
  activeScheduleOf,
  noActiveScheduleFailure,
} from "./active-schedule.ts";
import {
  isNoActiveScheduleMessage,
  storedActionOf,
} from "./schedule-presentation.ts";
import { scheduleRecordsOf } from "./schedule-records.ts";
import { storedScheduleText } from "./schedule-summary.ts";
import { scheduleTargetText, spokenSchedule } from "./schedule-target-label.ts";
import { scheduleTargetState } from "./schedule-target-state.ts";
import type { ScheduleToolServices } from "./schedule-tool-services.ts";

const cancelledScheduleFields = {
  state: Schema.Literal("cancelled"),
  shortDue: Schema.String,
};

const CancelledScheduleOutput = Schema.Union([
  Schema.Struct({
    ...cancelledScheduleFields,
    action: Schema.Struct({
      _tag: Schema.Literal("SendText"),
      text: Schema.String,
    }),
  }),
  Schema.Struct({
    ...cancelledScheduleFields,
    action: Schema.Struct({ _tag: Schema.Literal("RunPrompt") }),
  }),
]);

const decodeCancelled = Schema.decodeUnknownOption(CancelledScheduleOutput);

const doneItemOf = (output: unknown): DoneItem | undefined =>
  Option.getOrUndefined(
    Option.map(decodeCancelled(output), ({ action, shortDue }) =>
      action._tag === "SendText"
        ? {
            ownerLine: `Reminder cancelled: ${quotedInLine(action.text)}, ${shortDue}`,
            listedAs: `Reminder cancelled, ${shortDue}`,
          }
        : {
            ownerLine: `Scheduled Task cancelled, ${shortDue}`,
            listedAs: `Scheduled Task cancelled, ${shortDue}`,
          }
    )
  );

export const cancelScheduleToolName = "cancel_schedule";

export const scheduleNotCancelledMessage =
  "The Schedule was not cancelled. Tell the Owner that you could not cancel it.";

const CancelScheduleInput = Schema.Struct({
  scheduleId: Schema.String.pipe(
    Schema.annotate({
      description:
        "The id of the active Schedule to cancel, from list_schedules or set_schedule.",
    })
  ),
});

export const cancelScheduleTool = (
  { schedules, undos, ownerTimeZone, progress, redactor }: ScheduleToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: cancelScheduleToolName,
      decidingValues: ({ scheduleId }) =>
        scheduleRecordsOf(schedules).pipe(
          Effect.map((records) =>
            targetArguments("scheduleId", [scheduleId], records)
          )
        ),
      callClass: "Undoable",
      resolve: ({ scheduleId }) =>
        Effect.all({
          schedule: activeScheduleOf(
            schedules,
            scheduleId,
            scheduleNotCancelledMessage
          ),
          timeZone: ownerTimeZone,
          now: DateTime.now,
        }),
      targetLabel: ({ schedule, timeZone, now }) => {
        const cancelled = {
          action: schedule.action,
          dueAt: schedule.nextDueAt,
          timeZone:
            schedule.repeat?.timeZone ??
            Option.getOrElse(timeZone, () => DateTime.zoneMakeOffset(0)),
        };
        return sameTarget(
          `cancel of ${scheduleTargetText(cancelled)}`,
          spokenSchedule("cancel", cancelled, now)
        );
      },
      change: changing("change to a Schedule"),
      undoable: () => true,
      recordsOf: ({ scheduleId }) => [scheduleRecordKey(scheduleId)],
      fixTarget: {
        keyOf: ({ scheduleId }) => scheduleId,
        isMiss: isNoActiveScheduleMessage,
      },
      doneItemOf,
      approvalSummary: ({ schedule }) =>
        `Cancel ${storedScheduleText(schedule)}`,
      targetState: ({ schedule }) => scheduleTargetState(schedule),
      ability: {
        group: "Schedules",
        hint: "Cancel a Schedule.",
      },
      description:
        "Cancel an active Schedule of the Owner. A cancelled Schedule never fires. Fails with a message, and changes nothing, when no active Schedule has the id.",
      inputSchema: CancelScheduleInput,
      failureMessage: scheduleNotCancelledMessage,
      work: Effect.fnUntraced(function* cancelActiveEffect(
        { schedule: { scheduleId } },
        { toolCallId }
      ) {
        const result = yield* schedules.cancel({ scheduleId, eventId });
        if (result._tag === "None") {
          return yield* noActiveScheduleFailure(scheduleId);
        }
        const cancelled = result.value;
        yield* undos
          .record({
            eventId,
            toolCallId,
            inverse: {
              _tag: "RestoreSchedule",
              scheduleId,
              cancelledAt: DateTime.formatIso(cancelled.changedAt),
              kind:
                cancelled.action._tag === "SendText"
                  ? "Reminder"
                  : "Scheduled Task",
            },
          })
          .pipe(Effect.orDie);
        const timeZone = Option.getOrElse(yield* ownerTimeZone, () =>
          DateTime.zoneMakeOffset(0)
        );
        return {
          scheduleId,
          action: storedActionOf(cancelled),
          state: cancelled.state,
          shortDue: shortLocalTimeOf(
            cancelled.nextDueAt,
            cancelled.repeat?.timeZone ?? timeZone
          ),
        };
      }),
    }
  );
