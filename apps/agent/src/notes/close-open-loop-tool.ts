import { Cause, Effect, Option, Schema } from "effect";

import { targetArguments, valueArgument } from "../approval/deciding-values.ts";
import { distinctIdsOf, namesSeveral } from "../approval/distinct-ids.ts";
import { openLoopRecordKey } from "../approval/record-keys.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { spokenChange, spokenNameOf } from "../receipt/spoken-change.ts";
import { sameTarget, targetTitle } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import type { ScheduleToolServices } from "../schedule/schedule-tool-services.ts";
import { knownNotesOf } from "./known-notes.ts";
import { NoOpenLoop } from "./no-open-loop.ts";
import { noteRecordsOf } from "./note-records.ts";
import { noteText } from "./note-summary.ts";
import { noteTargetState } from "./note-target-state.ts";
import {
  isUnknownNotesMessage,
  noteToolFailureMessage,
} from "./note-tool-failure-message.ts";
import type { NoteToolServices } from "./note-tool-services.ts";
import { NoteIdSchema, noteOpField } from "./notes-input-fields.ts";
import { notesToolName, notesWith } from "./notes-tool-names.ts";
import type { Note } from "./notes.ts";
import { OpenLoopClosedReasonSchema } from "./open-loop.ts";
import { openLoopForModel, textForModel } from "./recalled-note.ts";
import { reopenInverseOf } from "./reopen-inverse.ts";

export const openLoopNotClosedMessage =
  "The Open Loop was not closed. Tell the Owner that you could not close it.";

export const noOpenLoopEnd = " has no open Open Loop, so";

const isNoOpenLoopMessage = (message: string) =>
  message.startsWith("The Note ") && message.includes(noOpenLoopEnd);

export const noOpenLoopMessage = (...noteIds: readonly string[]) =>
  `The Note ${noteIds.join(", ")}${noOpenLoopEnd} nothing was closed. Use a Note id whose Open Loop is open, from ${notesWith("open_loops")} or ${notesWith("search")}.`;

export const closeNeedsNotesMessage =
  "Nothing was closed. Give noteIds with the id of each Note whose Open Loop to close.";

export const closeOnOwnInitiativeMessage =
  "Nothing was closed. When you tidy up by yourself, close one Open Loop for each call, or offer the set to the Owner.";

export const setClosedNext = `openLoopsLeft is the number of Open Loops that stay open: when it is more than the Owner wants to keep, call ${notesWith("open_loops")} and close the rest now. Say it in one short sentence, with the number of what you closed in digits and what stays. Do not list each one, and do not offer an undo.`;

const CloseOpenLoopInput = Schema.Struct({
  op: noteOpField("close_loop"),
  noteIds: Schema.Array(NoteIdSchema).pipe(
    Schema.check(Schema.isMinLength(1)),
    Schema.annotate({
      description:
        "The id of each Note whose Open Loop to close with the same reason.",
    })
  ),
  reason: OpenLoopClosedReasonSchema.pipe(
    Schema.annotate({
      description:
        "Why it is closed: done when the Owner did it, dropped when the Owner will not do it, replaced when another Note takes its place.",
    })
  ),
  onYourOwnInitiative: Schema.optionalKey(
    Schema.Boolean.pipe(
      Schema.annotate({
        description:
          "Set true only when you tidy up by yourself: the Owner did not ask to close it and did not say that it is done or dropped. Leave it out in each other case.",
      })
    )
  ),
});

type CloseOpenLoopCall = typeof CloseOpenLoopInput.Type;

const idsOfCall = ({ noteIds }: CloseOpenLoopCall) =>
  distinctIdsOf(undefined, noteIds);

const closesSeveral = ({ noteIds }: CloseOpenLoopCall) =>
  namesSeveral(undefined, noteIds);

const severalOpenLoops = "several";

type ClosingNotes = readonly [Note, ...Note[]];

const closeFailureMessage = (cause: Cause.Cause<unknown>) => {
  const error = Cause.findErrorOption(cause);
  return Option.isSome(error) && error.value instanceof NoOpenLoop
    ? noOpenLoopMessage(error.value.noteId)
    : noteToolFailureMessage(cause, {
        unknownNotesConsequence: "Nothing was closed.",
        otherwise: openLoopNotClosedMessage,
      });
};

const resolveClose = (notes: NoteToolServices["notes"], eventId: string) =>
  Effect.fnUntraced(function* resolveCloseEffect(call: CloseOpenLoopCall) {
    const { reason, onYourOwnInitiative } = call;
    if (onYourOwnInitiative === true && closesSeveral(call)) {
      return yield* new ToolFailed({ message: closeOnOwnInitiativeMessage });
    }
    const [first, ...more] = yield* knownNotesOf(notes, idsOfCall(call), {
      consequence: "Nothing was closed.",
      readFailed: openLoopNotClosedMessage,
    });
    if (first === undefined) {
      return yield* new ToolFailed({ message: closeNeedsNotesMessage });
    }
    const closing: ClosingNotes = [first, ...more];
    const notOpen = yield* Effect.filter(closing, (note) =>
      note.openLoop?._tag === "Open"
        ? Effect.succeed(false)
        : notes
            .closedInEvent(note, { noteId: note.noteId, eventId, reason })
            .pipe(Effect.map((closedAlready) => !closedAlready))
    ).pipe(
      Effect.mapError(
        () => new ToolFailed({ message: openLoopNotClosedMessage })
      )
    );
    if (notOpen.length > 0) {
      return yield* new ToolFailed({
        message: noOpenLoopMessage(...notOpen.map(({ noteId }) => noteId)),
        reasonForOwner: "The Open Loop is already closed or does not exist",
      });
    }
    return { closing, reason };
  });

export const closeOpenLoopTool = (
  {
    notes,
    ownerTimeZone,
    undos,
    progress,
    redactor,
    turnOrigin,
  }: NoteToolServices & Pick<ScheduleToolServices, "turnOrigin">,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: notesToolName,
      change: changing("change to an Open Loop"),
      callClass: "Undoable",
      undoable: () => true,
      changesSeveralRecords: closesSeveral,
      isHousekeeping: ({ onYourOwnInitiative }) =>
        turnOrigin === "proactive" || onYourOwnInitiative === true,
      recordsOf: (call) => idsOfCall(call).map(openLoopRecordKey),
      fixTarget: {
        keyOf: (call) =>
          closesSeveral(call) ? severalOpenLoops : idsOfCall(call).join(","),
        isMiss: (message) =>
          isUnknownNotesMessage(message) || isNoOpenLoopMessage(message),
      },
      resolve: resolveClose(notes, eventId),
      decidingValues: (call) =>
        noteRecordsOf(notes).pipe(
          Effect.map((records) => [
            ...targetArguments("noteIds", idsOfCall(call), records),
            ...valueArgument("reason", OpenLoopClosedReasonSchema, call.reason),
          ])
        ),
      targetState: ({ closing }) =>
        closing.length === 1
          ? noteTargetState(closing[0])
          : { notes: closing.map(noteTargetState) },
      targetLabel: ({ closing, reason }) => {
        const [note] = closing;
        const count = closing.length;
        return count === 1
          ? sameTarget(
              `close of the Open Loop ${targetTitle(note.text)}`,
              spokenChange("mark", `${targetTitle(note.text)} as ${reason}`, [
                spokenNameOf(note.text),
              ])
            )
          : sameTarget(
              `close of ${count} Open Loops`,
              spokenChange("mark", `${count} notes as ${reason}`, [
                String(count),
              ])
            );
      },
      approvalSummary: ({ closing, reason }) =>
        closing.length === 1
          ? `Close the Open Loop of ${noteText(closing[0])} as ${reason}`
          : [
              `Close ${closing.length} Open Loops as ${reason}:`,
              ...closing.map((note) => `- ${noteText(note)}`),
            ].join("\n"),
      description:
        "{noteIds, reason, onYourOwnInitiative?}: close the Open Loops of one or more Notes in one call. The Notes stay.",
      inputSchema: CloseOpenLoopInput,
      failureMessage: closeFailureMessage,
      work: Effect.fnUntraced(function* closeOpenLoopEffect(
        { closing: [first, ...others], reason },
        { toolCallId }
      ) {
        const closeOne = ({ noteId }: Note) =>
          notes.closeOpenLoop({ noteId, eventId, reason });
        const close = yield* closeOne(first);
        const more = yield* Effect.forEach(others, closeOne);
        const inverse = reopenInverseOf([close, ...more]);
        if (inverse !== undefined) {
          yield* undos
            .record({ eventId, toolCallId, inverse })
            .pipe(Effect.orDie);
        }
        const { note, alreadyClosed } = close;
        if (more.length === 0) {
          return {
            noteId: note.noteId,
            text: textForModel(note),
            openLoop: openLoopForModel(note, yield* ownerTimeZone),
            alreadyClosed,
          };
        }
        const { openLoopCount } = yield* notes.listOpenLoops({
          offset: 0,
          limit: 1,
        });
        return {
          closed: [close, ...more].map((closed) => ({
            noteId: closed.note.noteId,
          })),
          closedCount: more.length + 1,
          openLoopsLeft: openLoopCount,
          alreadyClosed: inverse === undefined,
          next: setClosedNext,
        };
      }),
    }
  );
