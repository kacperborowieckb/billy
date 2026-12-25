import { DateTime, Effect, Option, Schema } from "effect";

import { targetArguments, textArgument } from "../approval/deciding-values.ts";
import { makeProposalToolName } from "../approval/proposal-tool-names.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { closedOpenLoopsAmong, knownNotesOf } from "../notes/known-notes.ts";
import { noteRecordsOf } from "../notes/note-records.ts";
import { noteListText } from "../notes/note-summary.ts";
import {
  isUnknownNotesMessage,
  noteToolFailureMessage,
} from "../notes/note-tool-failure-message.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { clockNamesOf, spokenChange } from "../receipt/spoken-change.ts";
import { targetTitles } from "../receipt/target-label.ts";
import { changeResultOfRun, changing } from "../receipt/tool-change.ts";
import type { ChangeResult, SavedItem } from "../receipt/tool-change.ts";
import { setTimeZoneCall, settingsWith } from "../settings/settings-names.ts";
import { localDueTimeFormat } from "../time/local-due-time.ts";
import { shortLocalTimeOf } from "../time/local-time.ts";
import { refuseAtAgentScheduleLimit } from "./active-agent-schedule-limit-reached.ts";
import { refuseAtScheduledTaskLimit } from "./active-scheduled-task-limit-reached.ts";
import { notOpenLoopsMessage, refuseNotOpenLoops } from "./not-open-loops.ts";
import {
  scheduleActionArguments,
  scheduleDueArguments,
} from "./schedule-deciding-values.ts";
import { resolveScheduleDue } from "./schedule-due.ts";
import { scheduleOf } from "./schedule-presentation.ts";
import {
  requireRoomForAgentSchedule,
  requireRoomForScheduledTask,
} from "./schedule-room.ts";
import {
  scheduleActionText,
  scheduleDueText,
  scheduleKindOf,
} from "./schedule-summary.ts";
import {
  scheduleTargetText,
  spokenSchedule,
  spokenScheduleKindOf,
} from "./schedule-target-label.ts";
import type { ScheduleToolServices } from "./schedule-tool-services.ts";
import { isStillSetAs } from "./schedule.ts";
import {
  followUpWithFixedPrompt,
  followUpWithFocus,
  isFollowUpCall,
  SetScheduleInput,
} from "./set-schedule-input.ts";
import type { SetScheduleCall } from "./set-schedule-input.ts";

export const setScheduleToolName = "set_schedule";

export const scheduleNotSetMessage =
  "The Schedule was not set. Tell the Owner that you could not set it.";

export const noTimeZoneForScheduleMessage = `The time zone of the Owner is not known, so no Schedule was set. Ask the Owner where they live or for their time zone, call ${setTimeZoneCall}, and then set the Schedule.`;

export const invalidLocalDueTimeMessage = `The due time is not a real local date and time in the form ${localDueTimeFormat}. No Schedule was set. Check the date and call ${setScheduleToolName} again.`;

export const dueTimeInThePastMessage =
  "The due time is in the past, so no Schedule was set. Tell the Owner that the time has passed and ask for a time in the future.";

export const noDueGivenMessage = `Neither a local due time nor a repeat rule was given, so no Schedule was set. Ask the Owner when the Schedule is due, and call ${setScheduleToolName} again.`;

export const dueAndRepeatGivenMessage = `Both a local due time and a repeat rule were given, so no Schedule was set. Give only one of them and call ${setScheduleToolName} again.`;

export const mutedOpenLoopsStart =
  "The Owner asked for less of these Open Loops: ";

export const mutedOpenLoopsMessage = (noteIds: readonly string[]) =>
  `${mutedOpenLoopsStart}${noteIds.join(", ")}. No Schedule was set. They appear only in the Brief. Set no follow-up for them.`;

export const scheduleChangedSinceSetMessage =
  "This Schedule was set before and was changed or ended since, so nothing was changed. Tell the Owner this, and call list_schedules to see the active Schedules.";

export const followUpNeedsOpenLoopsMessage = `A follow-up needs at least one Open Loop and the RunPrompt Action, so no Schedule was set. Pass the ids of the Open Loops in openLoopIds, with a RunPrompt action, and call ${setScheduleToolName} again.`;

const FollowUpOutputSchema = Schema.Struct({
  scheduleId: Schema.String,
  setBy: Schema.Literal("agent"),
  shortDue: Schema.String,
  alreadySet: Schema.Boolean,
});

const decodeFollowUpOutput = Schema.decodeUnknownOption(FollowUpOutputSchema);

const followUpOutputOf = (output: unknown) =>
  Option.filter(decodeFollowUpOutput(output), ({ alreadySet }) => !alreadySet);

const savedItemsOf = (output: unknown): readonly SavedItem[] =>
  Option.match(followUpOutputOf(output), {
    onNone: () => [],
    onSome: ({ scheduleId, shortDue }) => [
      {
        ownerLine: `Follow-up set: ${shortDue}`,
        savedAs: `follow-up Schedule ${scheduleId}`,
        addsTarget: true,
      },
    ],
  });

const changeResultOf = (output: unknown): ChangeResult =>
  Option.isSome(followUpOutputOf(output))
    ? "listed_as_saved"
    : changeResultOfRun(output);

const resolveSet = (
  {
    schedules,
    notes,
    ownerTimeZone,
    mutedAmong,
    turnOrigin,
    maxActiveScheduledTasks,
    maxActiveAgentSchedules,
  }: ScheduleToolServices,
  eventId: string
) =>
  Effect.fnUntraced(function* resolveSetEffect({
    action,
    localDueTime,
    repeat,
    noteId,
    openLoopIds = [],
    ownerAskedForSchedule,
  }: SetScheduleCall) {
    const hasOpenLoops = openLoopIds.length > 0;
    const isFollowUp =
      turnOrigin === "proactive" ||
      (hasOpenLoops && ownerAskedForSchedule !== true);
    if (isFollowUp && (!hasOpenLoops || action._tag !== "RunPrompt")) {
      return yield* new ToolFailed({ message: followUpNeedsOpenLoopsMessage });
    }
    if (isFollowUp) {
      const muted = yield* mutedAmong(openLoopIds).pipe(
        Effect.mapError(
          () => new ToolFailed({ message: scheduleNotSetMessage })
        )
      );
      if (muted.length > 0) {
        return yield* new ToolFailed({ message: mutedOpenLoopsMessage(muted) });
      }
    }
    const timeZone = yield* ownerTimeZone;
    if (Option.isNone(timeZone)) {
      return yield* new ToolFailed({ message: noTimeZoneForScheduleMessage });
    }
    const due = yield* resolveScheduleDue(
      { localDueTime, repeat },
      timeZone.value,
      {
        bothGiven: dueAndRepeatGivenMessage,
        invalidLocalDueTime: invalidLocalDueTimeMessage,
        localDueTimeInThePast: dueTimeInThePastMessage,
      }
    );
    if (Option.isNone(due)) {
      return yield* new ToolFailed({ message: noDueGivenMessage });
    }
    const knownNotes = yield* knownNotesOf(
      notes,
      [...(noteId === undefined ? [] : [noteId]), ...openLoopIds],
      {
        consequence: "No Schedule was set.",
        readFailed: scheduleNotSetMessage,
      }
    );
    const setBy = isFollowUp ? ("agent" as const) : ("owner" as const);
    const alreadySet = yield* schedules
      .isAlreadySet({
        action,
        setBy,
        noteId,
        openLoopIds,
        dueAt: due.value.dueAt,
        repeat: due.value.repeat,
        sourceEventId: eventId,
      })
      .pipe(
        Effect.mapError(
          () => new ToolFailed({ message: scheduleNotSetMessage })
        )
      );
    if (!alreadySet) {
      const notOpen = yield* closedOpenLoopsAmong(
        notes,
        openLoopIds,
        scheduleNotSetMessage
      );
      if (notOpen.length > 0) {
        return yield* new ToolFailed({ message: notOpenLoopsMessage(notOpen) });
      }
      if (setBy === "agent") {
        yield* requireRoomForAgentSchedule(
          schedules,
          maxActiveAgentSchedules,
          scheduleNotSetMessage
        );
      } else if (action._tag === "RunPrompt") {
        yield* requireRoomForScheduledTask(
          schedules,
          maxActiveScheduledTasks,
          scheduleNotSetMessage
        );
      }
    }
    return {
      action,
      setBy,
      noteId,
      openLoopIds,
      knownNotes,
      due: due.value,
      timeZone: timeZone.value,
      now: yield* DateTime.now,
      dueText: scheduleDueText({ localDueTime, repeat }),
    };
  });

export const setScheduleTool = (
  services: ScheduleToolServices,
  eventId: string
) => {
  const {
    schedules,
    undos,
    progress,
    redactor,
    maxActiveScheduledTasks,
    maxActiveAgentSchedules,
  } = services;
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: setScheduleToolName,
      change: changing("new Schedule"),
      callClass: "Undoable",
      resolve: resolveSet(services, eventId),
      decidingValues: ({
        action,
        localDueTime,
        repeat,
        noteId,
        openLoopIds = [],
        focus,
      }) =>
        noteRecordsOf(services.notes).pipe(
          Effect.map((records) => [
            ...scheduleActionArguments(action),
            ...scheduleDueArguments({ localDueTime, repeat }),
            ...targetArguments("noteId", [noteId], records),
            ...targetArguments("openLoopIds", openLoopIds, records),
            ...textArgument("focus", focus),
          ])
        ),
      targetLabel: ({
        action,
        setBy,
        knownNotes,
        openLoopIds,
        due,
        timeZone,
        now,
      }) => {
        const zone = due.repeat?.timeZone ?? timeZone;
        if (setBy === "agent") {
          const loops = targetTitles(
            knownNotes
              .filter(({ noteId }) => openLoopIds.includes(noteId))
              .map(({ text }) => text)
          );
          const time = shortLocalTimeOf(due.dueAt, zone);
          const spoken = spokenChange(
            "set",
            `${time} as the time to look again at ${loops}`,
            clockNamesOf(time)
          );
          return {
            ran: `for ${loops}`,
            notRun: `new follow-up for ${loops}`,
            spoken: { ran: spoken, notRun: spoken },
          };
        }
        return {
          ran: scheduleTargetText({ action, dueAt: due.dueAt, timeZone: zone }),
          notRun: `new ${scheduleKindOf(action)}, ${shortLocalTimeOf(due.dueAt, zone)}`,
          spoken: {
            ran: spokenSchedule(
              "set",
              { action, dueAt: due.dueAt, timeZone: zone },
              now
            ),
            notRun: spokenChange(
              "set",
              `the ${spokenScheduleKindOf(action)} for ${shortLocalTimeOf(due.dueAt, zone)}`
            ),
          },
        };
      },
      approvalSummary: ({ action, dueText }) =>
        `Set ${scheduleActionText(action)}, ${dueText}`,
      actionSummary: ({
        action,
        dueText,
        setBy,
        noteId,
        openLoopIds,
        knownNotes,
      }) =>
        [
          `Set ${setBy === "agent" ? "a follow-up, " : ""}${scheduleActionText(action)}, ${dueText}`,
          ...(noteId === undefined
            ? []
            : [`about ${noteListText(knownNotes, [noteId])}`]),
          ...(openLoopIds.length === 0
            ? []
            : [`for ${noteListText(knownNotes, openLoopIds)}`]),
        ].join(", "),
      undoable: () => true,
      isHousekeeping: (call) =>
        services.turnOrigin === "proactive" || isFollowUpCall(call),
      fixTarget: {
        keyOf: ({ action, noteId, openLoopIds = [] }) =>
          JSON.stringify([
            action._tag,
            action._tag === "SendText" ? action.text : action.prompt,
            noteId ?? null,
            [...new Set(openLoopIds)].toSorted(),
          ]),
        isMiss: isUnknownNotesMessage,
      },
      storesStandingInstruction: ({ action }) =>
        action._tag === "RunPrompt" ? { texts: [action.prompt] } : undefined,
      ability: {
        group: "Schedules",
        hint: "Set a Reminder, a Scheduled Task, or a follow-up, once or repeating daily, weekly, or monthly.",
        core: true,
      },
      description: `Set a Schedule for the Owner, one-time with localDueTime or repeating with repeat. The action says what happens at the due time. With SendText, the saved text is sent to the Owner in the chat; use it for fixed words for the Owner, such as a Reminder. With RunPrompt, the agent runs the saved prompt at the due time and sends the result. This is a Scheduled Task. A summary each morning or a plan of each day is the Brief and no Scheduled Task: use ${settingsWith("brief")}. Give its prompt in exactly the words of the Owner's message, with no rewording, because code refuses other words. A follow-up is a RunPrompt Schedule that you set yourself with openLoopIds, when the Owner did not ask for a Schedule (leave out ownerAskedForSchedule). For a follow-up, code writes the stored prompt: a fixed text that names the Open Loops. The text of prompt is not stored, so give any short text. Add what to check in focus, only a task about the Open Loops. Code stores the Focus only after a check. When it does not, the result says focusNotStored, and the follow-up runs with the fixed text alone. Use RunPrompt for work to do at the due time, such as listing open tasks from the Notes of that day. Give times as the local time of the Owner, and never compute a UTC offset. A repeating Schedule stays active after it runs. Another rule, such as every 2 weeks or every year, does not work yet: say so. Offer the nearest rule that works as a button with ${makeProposalToolName}, when you have it. Fails with a message when the time zone is not known, neither or both of localDueTime and repeat are given, the time is in the past, or the time is not real. Give the Owner the local date, weekday, and time of the first due time that it returns, and for a repeating Schedule how it repeats.`,
      inputSchema: SetScheduleInput,
      followUp: {
        isInput: Schema.is(SetScheduleInput),
        holds: isFollowUpCall,
        focusOf: ({ focus }) => focus,
        openLoopCountOf: ({ openLoopIds = [] }) => new Set(openLoopIds).size,
        storedWith: (input, keepFocus) =>
          keepFocus ? followUpWithFocus(input) : followUpWithFixedPrompt(input),
      },
      savedItemsOf,
      changeResultOf,
      failureMessage: (cause) =>
        noteToolFailureMessage(cause, {
          unknownNotesConsequence: "No Schedule was set.",
          otherwise: scheduleNotSetMessage,
        }),
      work: Effect.fnUntraced(function* storeScheduleEffect(
        { action, setBy, noteId, openLoopIds, due, timeZone },
        { ownerApproval, followUpFocus, toolCallId }
      ) {
        const request = {
          action,
          setBy,
          noteId,
          openLoopIds,
          dueAt: due.dueAt,
          repeat: due.repeat,
          sourceEventId: eventId,
          activeScheduledTaskLimit: maxActiveScheduledTasks,
          activeAgentScheduleLimit: maxActiveAgentSchedules,
        };
        const { schedule: stored, alreadySet } = yield* schedules
          .set(request)
          .pipe(
            refuseAtScheduledTaskLimit,
            refuseAtAgentScheduleLimit,
            refuseNotOpenLoops
          );
        if (
          ownerApproval !== undefined &&
          alreadySet &&
          !isStillSetAs(stored, request)
        ) {
          return yield* new ToolFailed({
            message: scheduleChangedSinceSetMessage,
            reasonForOwner: "The Schedule changed after this was offered",
          });
        }
        if (!alreadySet) {
          yield* undos
            .record({
              eventId,
              toolCallId,
              inverse: {
                _tag: "CancelSchedule",
                scheduleId: stored.scheduleId,
                changedAt: DateTime.formatIso(stored.changedAt),
              },
            })
            .pipe(Effect.orDie);
        }
        return {
          ...scheduleOf(stored, timeZone),
          timeZone: DateTime.zoneToString(timeZone),
          alreadySet,
          shortDue: shortLocalTimeOf(
            stored.nextDueAt,
            stored.repeat?.timeZone ?? timeZone
          ),
          ...(followUpFocus?._tag === "FocusDropped"
            ? { focusNotStored: followUpFocus.reason }
            : {}),
        };
      }),
    }
  );
};
