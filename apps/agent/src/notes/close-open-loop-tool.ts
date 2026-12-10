import { Cause, DateTime, Effect, Option, Schema } from "effect";

import { targetArguments, valueArgument } from "../approval/deciding-values.ts";
import { openLoopRecordKey } from "../approval/record-keys.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { sameTarget, targetTitle } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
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
import { OpenLoopClosedReasonSchema } from "./open-loop.ts";
import type { OpenLoop } from "./open-loop.ts";
import { openLoopForModel, textForModel } from "./recalled-note.ts";

export const closeOpenLoopToolName = "close_open_loop";

export const openLoopNotClosedMessage =
  "The Open Loop was not closed. Tell the Owner that you could not close it.";

export const noOpenLoopEnd = " has no open Open Loop, so";

const isNoOpenLoopMessage = (message: string) =>
  message.startsWith("The Note ") && message.includes(noOpenLoopEnd);

export const noOpenLoopMessage = (noteId: string) =>
  `The Note ${noteId}${noOpenLoopEnd} nothing was closed. Use a Note id whose Open Loop is open, from list_open_loops or search_notes.`;

const CloseOpenLoopInput = Schema.Struct({
  noteId: Schema.String.pipe(
    Schema.check(Schema.isPattern(/\S/u)),
    Schema.annotate({
      description:
        "The id of the Note whose Open Loop to close. Use an id that list_open_loops, search_notes, or capture_note returned.",
    })
  ),
  reason: OpenLoopClosedReasonSchema.pipe(
    Schema.annotate({
      description:
        "Why it is closed: done when the Owner did it, dropped when the Owner will not do it, replaced when another Note takes its place.",
    })
  ),
});

const storedOpenLoopFields = ({ kind, dueAt }: OpenLoop) => ({
  kind,
  ...(dueAt === undefined ? {} : { dueAt: DateTime.formatIso(dueAt) }),
});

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
  Effect.fnUntraced(function* resolveCloseEffect({
    noteId,
    reason,
  }: typeof CloseOpenLoopInput.Type) {
    const [note] = yield* knownNotesOf(notes, [noteId], {
      consequence: "Nothing was closed.",
      readFailed: openLoopNotClosedMessage,
    });
    const closedAlready =
      note !== undefined &&
      (yield* notes
        .closedInEvent(note, { noteId, eventId, reason })
        .pipe(
          Effect.mapError(
            () => new ToolFailed({ message: openLoopNotClosedMessage })
          )
        ));
    if (
      note === undefined ||
      (note.openLoop?._tag !== "Open" && !closedAlready)
    ) {
      return yield* new ToolFailed({
        message: noOpenLoopMessage(noteId),
        reasonForOwner: "The Open Loop is already closed or does not exist",
      });
    }
    return { note, reason };
  });

export const closeOpenLoopTool = (
  { notes, ownerTimeZone, undos, progress, redactor }: NoteToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: closeOpenLoopToolName,
      change: changing("change to an Open Loop"),
      callClass: "Undoable",
      undoable: () => true,
      recordsOf: ({ noteId }) => [openLoopRecordKey(noteId)],
      fixTarget: {
        keyOf: ({ noteId }) => noteId,
        isMiss: (message) =>
          isUnknownNotesMessage(message) || isNoOpenLoopMessage(message),
      },
      resolve: resolveClose(notes, eventId),
      decidingValues: ({ noteId, reason }) =>
        noteRecordsOf(notes).pipe(
          Effect.map((records) => [
            ...targetArguments("noteId", [noteId], records),
            ...valueArgument("reason", OpenLoopClosedReasonSchema, reason),
          ])
        ),
      targetState: ({ note }) => noteTargetState(note),
      targetLabel: ({ note }) =>
        sameTarget(`close of the Open Loop ${targetTitle(note.text)}`),
      approvalSummary: ({ note, reason }) =>
        `Close the Open Loop of ${noteText(note)} as ${reason}`,
      description:
        "Close the open Open Loop of one Note when the Owner says that it is done, dropped, or replaced. The Note stays. Fails with a message when no Note has the id or the Note has no open Open Loop. Say that it is closed only after it succeeded.",
      inputSchema: CloseOpenLoopInput,
      failureMessage: closeFailureMessage,
      work: Effect.fnUntraced(function* closeOpenLoopEffect(
        { note: target, reason },
        { toolCallId }
      ) {
        const { note, alreadyClosed, openedAs } = yield* notes.closeOpenLoop({
          noteId: target.noteId,
          eventId,
          reason,
        });
        if (
          !alreadyClosed &&
          openedAs !== undefined &&
          note.openLoop?._tag === "Closed"
        ) {
          yield* undos
            .record({
              eventId,
              toolCallId,
              inverse: {
                _tag: "ReopenOpenLoop",
                noteId: note.noteId,
                earlier: storedOpenLoopFields(openedAs),
                closed: {
                  ...storedOpenLoopFields(note.openLoop),
                  reason: note.openLoop.reason,
                  checkedAt: note.lastCheckedAt,
                },
              },
            })
            .pipe(Effect.orDie);
        }
        return {
          noteId: note.noteId,
          text: textForModel(note),
          openLoop: openLoopForModel(note, yield* ownerTimeZone),
          alreadyClosed,
        };
      }),
    }
  );
