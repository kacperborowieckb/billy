import { DateTime, Effect, Option, Schema } from "effect";

import { targetArguments } from "../approval/deciding-values.ts";
import { distinctIdsOf, namesSeveral } from "../approval/distinct-ids.ts";
import { scheduleRecordKey } from "../approval/record-keys.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { UndoRecordRequest } from "../receipt/change-undos.ts";
import { quotedInLine } from "../receipt/quoted-in-line.ts";
import { spokenChange } from "../receipt/spoken-change.ts";
import { sameTarget } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import type { DoneItem } from "../receipt/tool-change.ts";
import { shortLocalTimeOf } from "../time/local-time.ts";
import {
  activeSchedulesOf,
  noActiveScheduleFailure,
} from "./active-schedule.ts";
import {
  cancelledKindOf,
  cancelledSetNameOf,
  cancelledSetNames,
  spokenCancelledSets,
} from "./cancelled-kinds.ts";
import {
  isNoActiveScheduleMessage,
  storedActionOf,
} from "./schedule-presentation.ts";
import { scheduleRecordsOf } from "./schedule-records.ts";
import { storedScheduleText } from "./schedule-summary.ts";
import { scheduleTargetText, spokenSchedule } from "./schedule-target-label.ts";
import { scheduleTargetState } from "./schedule-target-state.ts";
import type { ScheduleToolServices } from "./schedule-tool-services.ts";
import type { Schedule } from "./schedule.ts";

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

const CancelledSetOutput = Schema.Struct({
  state: Schema.Literal("cancelled"),
  cancelledCount: Schema.Int,
  cancelledKind: Schema.Literals(cancelledSetNames),
});

const decodeCancelled = Schema.decodeUnknownOption(
  Schema.Union([CancelledScheduleOutput, CancelledSetOutput])
);

const doneItemOfCancel = (
  cancelled:
    | typeof CancelledScheduleOutput.Type
    | typeof CancelledSetOutput.Type
): DoneItem => {
  if ("cancelledCount" in cancelled) {
    const line = `${cancelled.cancelledKind} cancelled: ${cancelled.cancelledCount}`;
    return { ownerLine: line, listedAs: line };
  }
  const { action, shortDue } = cancelled;
  return action._tag === "SendText"
    ? {
        ownerLine: `Reminder cancelled: ${quotedInLine(action.text)}, ${shortDue}`,
        listedAs: `Reminder cancelled, ${shortDue}`,
      }
    : {
        ownerLine: `Scheduled Task cancelled, ${shortDue}`,
        listedAs: `Scheduled Task cancelled, ${shortDue}`,
      };
};

const doneItemOf = (output: unknown): DoneItem | undefined =>
  Option.getOrUndefined(Option.map(decodeCancelled(output), doneItemOfCancel));

export const cancelScheduleToolName = "cancel_schedule";

export const scheduleNotCancelledMessage =
  "The Schedule was not cancelled. Tell the Owner that you could not cancel it.";

export const cancelNeedsSchedulesMessage =
  "Nothing was cancelled. Give scheduleId for one Schedule, or scheduleIds with the id of each Schedule to cancel.";

export const setCancelledNext =
  "Say it in one short sentence, with the number of what you cancelled in digits and what stays. Do not list each one, and do not offer an undo.";

const CancelScheduleInput = Schema.Struct({
  scheduleId: Schema.optionalKey(
    Schema.String.pipe(
      Schema.annotate({
        description:
          "The id of the active Schedule to cancel, from list_schedules or set_schedule. For more than one, use scheduleIds.",
      })
    )
  ),
  scheduleIds: Schema.optionalKey(
    Schema.Array(Schema.String).pipe(
      Schema.check(Schema.isMinLength(1)),
      Schema.annotate({
        description:
          "The id of each active Schedule to cancel, all in one call, so that one undo brings all of them back. When the Owner wants to cancel all or most of them, call list_schedules first and give the id of each one that goes.",
      })
    )
  ),
});

type CancelScheduleCall = typeof CancelScheduleInput.Type;

const idsOfCall = ({ scheduleId, scheduleIds }: CancelScheduleCall) =>
  distinctIdsOf(scheduleId, scheduleIds);

const cancelsSeveral = ({ scheduleId, scheduleIds }: CancelScheduleCall) =>
  namesSeveral(scheduleId, scheduleIds);

const severalSchedules = "several";

type CancelledSchedules = readonly [Schedule, ...Schedule[]];

const setNameOf = (schedules: readonly Schedule[]) =>
  cancelledSetNameOf(schedules.map(cancelledKindOf));

const cancelledPartOf = (cancelled: Schedule) => ({
  scheduleId: cancelled.scheduleId,
  cancelledAt: DateTime.formatIso(cancelled.changedAt),
  kind: cancelledKindOf(cancelled),
});

const inverseOf = ([
  first,
  ...more
]: CancelledSchedules): UndoRecordRequest["inverse"] => ({
  _tag: "RestoreSchedule",
  ...cancelledPartOf(first),
  ...(more.length === 0 ? {} : { more: more.map(cancelledPartOf) }),
});

const resolveCancel = ({
  schedules,
  dailyBriefId,
  ownerTimeZone,
}: Pick<
  ScheduleToolServices,
  "schedules" | "dailyBriefId" | "ownerTimeZone"
>) =>
  Effect.fnUntraced(function* resolveCancelEffect(call: CancelScheduleCall) {
    const [schedule, ...more] = yield* activeSchedulesOf(
      { schedules, dailyBriefId },
      idsOfCall(call),
      scheduleNotCancelledMessage
    );
    if (schedule === undefined) {
      return yield* new ToolFailed({ message: cancelNeedsSchedulesMessage });
    }
    const active: CancelledSchedules = [schedule, ...more];
    return {
      active,
      timeZone: yield* ownerTimeZone,
      now: yield* DateTime.now,
    };
  });

export const cancelScheduleTool = (
  {
    schedules,
    dailyBriefId,
    undos,
    ownerTimeZone,
    progress,
    redactor,
  }: ScheduleToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: cancelScheduleToolName,
      decidingValues: (call) =>
        scheduleRecordsOf(schedules).pipe(
          Effect.map((records) =>
            targetArguments(
              call.scheduleIds === undefined ? "scheduleId" : "scheduleIds",
              idsOfCall(call),
              records
            )
          )
        ),
      callClass: "Undoable",
      resolve: resolveCancel({ schedules, dailyBriefId, ownerTimeZone }),
      targetLabel: ({ active, timeZone, now }) => {
        const [schedule] = active;
        const count = active.length;
        if (count > 1) {
          const setName = setNameOf(active);
          return sameTarget(
            `cancel of ${count} ${setName}`,
            spokenChange("cancel", `${count} ${spokenCancelledSets[setName]}`, [
              String(count),
            ])
          );
        }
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
      changesSeveralRecords: cancelsSeveral,
      recordsOf: (call) => idsOfCall(call).map(scheduleRecordKey),
      fixTarget: {
        keyOf: (call) =>
          cancelsSeveral(call) ? severalSchedules : idsOfCall(call).join(","),
        isMiss: isNoActiveScheduleMessage,
      },
      doneItemOf,
      approvalSummary: ({ active }) =>
        active.length === 1
          ? `Cancel ${storedScheduleText(active[0])}`
          : [
              `Cancel ${active.length} ${setNameOf(active)}:`,
              ...active.map((schedule) => `- ${storedScheduleText(schedule)}`),
            ].join("\n"),
      targetState: ({ active }) =>
        active.length === 1
          ? scheduleTargetState(active[0])
          : { schedules: active.map(scheduleTargetState) },
      ability: {
        group: "Schedules",
        hint: "Cancel Schedules.",
      },
      description:
        "Cancel one active Schedule of the Owner, or several in one call with scheduleIds. A cancelled Schedule never fires. Fails with a message, and changes nothing, when no active Schedule has one of the ids.",
      inputSchema: CancelScheduleInput,
      failureMessage: scheduleNotCancelledMessage,
      work: Effect.fnUntraced(function* cancelActiveEffect(
        { active: [first, ...others] },
        { toolCallId }
      ) {
        const cancelOne = Effect.fnUntraced(function* cancelOne({
          scheduleId,
        }: Schedule) {
          const result = yield* schedules.cancel({ scheduleId, eventId });
          return Option.isNone(result)
            ? yield* noActiveScheduleFailure(scheduleId)
            : result.value;
        });
        const cancelled = yield* cancelOne(first);
        const more = yield* Effect.forEach(others, cancelOne);
        yield* undos
          .record({
            eventId,
            toolCallId,
            inverse: inverseOf([cancelled, ...more]),
          })
          .pipe(Effect.orDie);
        if (more.length > 0) {
          return {
            state: "cancelled" as const,
            cancelledCount: more.length + 1,
            cancelledKind: setNameOf([cancelled, ...more]),
            next: setCancelledNext,
          };
        }
        const timeZone = Option.getOrElse(yield* ownerTimeZone, () =>
          DateTime.zoneMakeOffset(0)
        );
        return {
          scheduleId: cancelled.scheduleId,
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
