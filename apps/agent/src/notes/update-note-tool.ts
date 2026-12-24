import { Effect, Schema } from "effect";

import { countOf, quoted } from "../approval/approval-summary.ts";
import { targetArguments, textArgument } from "../approval/deciding-values.ts";
import { openLoopRecordKey } from "../approval/record-keys.ts";
import { savingRunOfCall } from "../approval/saved-value-trust.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { spokenChange, spokenNameOf } from "../receipt/spoken-change.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import { knownNotesOf, noteDoesNotExistReasonForOwner } from "./known-notes.ts";
import { noteIdListSchema } from "./note-id-list-schema.ts";
import { noteRecordsOf } from "./note-records.ts";
import { noteListText, noteText, openLoopText } from "./note-summary.ts";
import { noteTargetState } from "./note-target-state.ts";
import {
  isUnknownEditedNoteMessage,
  noteToolFailureMessage,
  unknownEditedNoteMessage,
} from "./note-tool-failure-message.ts";
import type { NoteToolServices } from "./note-tool-services.ts";
import {
  openLoopEditArguments,
  OpenLoopInputSchema,
  openLoopRequestOf,
} from "./open-loop-input.ts";
import { openLoopForModel, textForModel } from "./recalled-note.ts";

export const updateNoteToolName = "update_note";

export const noteNotUpdatedMessage =
  "The Note was not updated. Tell the Owner that you could not change it.";

export const inBothLinkListsText =
  "are in both linkedNoteIds and unlinkedNoteIds";

export const linkedAndUnlinkedMessage = (noteIds: readonly string[]) =>
  `The Note was not updated. The Note ids ${noteIds.join(", ")} ${inBothLinkListsText}. Give each id in one list only and call ${updateNoteToolName} again.`;

export const nothingToUpdateMessage =
  "The Note was not updated. Give new text, Notes to link, Notes to unlink, or an Open Loop.";

const UpdateNoteInput = Schema.Struct({
  noteId: Schema.String.pipe(
    Schema.check(Schema.isPattern(/\S/u)),
    Schema.annotate({
      description:
        "The id of the Note to change. Use an id that search_notes or capture_note returned.",
    })
  ),
  text: Schema.optionalKey(
    Schema.String.pipe(
      Schema.check(Schema.isPattern(/\S/u)),
      Schema.annotate({
        description:
          "The whole new text of the Note, with the follow-up of the Owner applied. It replaces the old text.",
      })
    )
  ),
  linkedNoteIds: Schema.optionalKey(
    noteIdListSchema("Note ids of existing Notes to link to this Note.")
  ),
  unlinkedNoteIds: Schema.optionalKey(
    noteIdListSchema("Note ids of Notes to unlink from this Note.")
  ),
  openLoop: Schema.optionalKey(
    OpenLoopInputSchema.pipe(
      Schema.annotate({
        description:
          "The whole new Open Loop of the Note. It opens one when the Note has none, and replaces the kind and the due time of an open one. On a closed Open Loop it opens it again and clears its close reason, so give it only when the Owner takes the task up again. Leave out localDueTime only when it has no due date. To close an Open Loop, use close_open_loop.",
      })
    )
  ),
});

const resolveUpdate = ({
  notes,
  ownerTimeZone,
}: Pick<NoteToolServices, "notes" | "ownerTimeZone">) =>
  Effect.fnUntraced(function* resolveUpdateEffect({
    noteId,
    text,
    linkedNoteIds = [],
    unlinkedNoteIds = [],
    openLoop,
  }: typeof UpdateNoteInput.Type) {
    if (
      text === undefined &&
      linkedNoteIds.length === 0 &&
      unlinkedNoteIds.length === 0 &&
      openLoop === undefined
    ) {
      return yield* new ToolFailed({ message: nothingToUpdateMessage });
    }
    const linkedAndUnlinked = linkedNoteIds.filter((linkedId) =>
      unlinkedNoteIds.includes(linkedId)
    );
    if (linkedAndUnlinked.length > 0) {
      return yield* new ToolFailed({
        message: linkedAndUnlinkedMessage(linkedAndUnlinked),
      });
    }
    const openLoopRequest = yield* openLoopRequestOf(openLoop, ownerTimeZone, {
      toolName: updateNoteToolName,
      consequence: "Nothing was changed.",
    });
    const [note] = yield* notes
      .byIds([noteId])
      .pipe(
        Effect.mapError(
          () => new ToolFailed({ message: noteNotUpdatedMessage })
        )
      );
    if (note === undefined) {
      return yield* new ToolFailed({
        message: unknownEditedNoteMessage(noteId),
        reasonForOwner: noteDoesNotExistReasonForOwner,
      });
    }
    const knownNotes = yield* knownNotesOf(
      notes,
      [noteId, ...linkedNoteIds, ...unlinkedNoteIds],
      { consequence: "Nothing was changed.", readFailed: noteNotUpdatedMessage }
    );
    return {
      note,
      knownNotes,
      text,
      linkedNoteIds,
      unlinkedNoteIds,
      openLoop,
      openLoopRequest,
    };
  });

const editedTitle = (earlierText: string, storedText: string) => {
  const earlier = targetTitle(earlierText);
  const stored = targetTitle(storedText);
  return earlier === stored ? stored : `${earlier}, now ${stored}`;
};

export const updateNoteTool = (
  { notes, ownerTimeZone, undos, progress, redactor }: NoteToolServices,
  ownerWords: string | undefined,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: updateNoteToolName,
      change: changing("change to a Note"),
      callClass: "Undoable",
      undoable: () => true,
      fixTarget: {
        keyOf: ({ noteId }) => noteId,
        isMiss: isUnknownEditedNoteMessage,
      },
      recordsOf: ({ noteId, openLoop }) =>
        openLoop === undefined ? [] : [openLoopRecordKey(noteId)],
      resolve: resolveUpdate({ notes, ownerTimeZone }),
      decidingValues: ({
        noteId,
        text,
        linkedNoteIds = [],
        unlinkedNoteIds = [],
        openLoop,
      }) =>
        noteRecordsOf(notes).pipe(
          Effect.map((records) => [
            ...targetArguments("noteId", [noteId], records),
            ...textArgument("text", text),
            ...targetArguments("linkedNoteIds", linkedNoteIds, records),
            ...targetArguments("unlinkedNoteIds", unlinkedNoteIds, records),
            ...openLoopEditArguments(openLoop),
          ])
        ),
      targetState: ({ knownNotes }) =>
        knownNotes
          .toSorted((first, second) =>
            first.noteId.localeCompare(second.noteId)
          )
          .map(noteTargetState),
      targetLabel: ({ note, text }) => ({
        ran: `change to Note ${editedTitle(note.text, text ?? note.text)}`,
        notRun: `change to Note ${targetTitle(note.text)}`,
        spoken: {
          ran: spokenChange(
            "change",
            `the note ${editedTitle(note.text, text ?? note.text)}`,
            [note.text, text ?? note.text].map(spokenNameOf)
          ),
          notRun: spokenChange("change", `the note ${targetTitle(note.text)}`),
        },
      }),
      approvalSummary: ({
        note,
        text,
        linkedNoteIds,
        unlinkedNoteIds,
        openLoop,
      }) =>
        [
          `Change ${noteText(note)}`,
          ...(text === undefined ? [] : [`new text ${quoted(text)}`]),
          ...(linkedNoteIds.length === 0
            ? []
            : [`link ${countOf(linkedNoteIds.length, "Note", "Notes")}`]),
          ...(unlinkedNoteIds.length === 0
            ? []
            : [`unlink ${countOf(unlinkedNoteIds.length, "Note", "Notes")}`]),
          ...(openLoop === undefined ? [] : [openLoopText(openLoop)]),
        ].join(", "),
      actionSummary: ({
        note,
        knownNotes,
        text,
        linkedNoteIds,
        unlinkedNoteIds,
        openLoop,
      }) =>
        [
          `Change ${noteText(note)}`,
          ...(text === undefined ? [] : [`new text ${quoted(text)}`]),
          ...(linkedNoteIds.length === 0
            ? []
            : [`link to ${noteListText(knownNotes, linkedNoteIds)}`]),
          ...(unlinkedNoteIds.length === 0
            ? []
            : [`unlink ${noteListText(knownNotes, unlinkedNoteIds)}`]),
          ...(openLoop === undefined ? [] : [openLoopText(openLoop)]),
        ].join(", "),
      ability: {
        group: "Notes",
        hint: "Change a Note, link it to other Notes, or open or move its Open Loop.",
      },
      description:
        "Change one existing Note after a follow-up of the Owner: replace its text, link or unlink other Notes, or open or change its Open Loop. Creates no new Note.",
      inputSchema: UpdateNoteInput,
      failureMessage: (cause) =>
        noteToolFailureMessage(cause, {
          unknownNotesConsequence: "Nothing was changed.",
          otherwise: noteNotUpdatedMessage,
        }),
      work: Effect.fnUntraced(function* updateNoteEffect(
        { note: target, text, linkedNoteIds, unlinkedNoteIds, openLoopRequest },
        call
      ) {
        const { toolCallId } = call;
        const {
          note,
          linkedNoteIds: linked,
          edit,
        } = yield* notes.update({
          noteId: target.noteId,
          eventId,
          text,
          linkedNoteIds,
          unlinkedNoteIds,
          openLoop: openLoopRequest,
          savingRun: savingRunOfCall(call, ownerWords),
        });
        if (edit !== undefined) {
          yield* undos
            .record({
              eventId,
              toolCallId,
              inverse: { _tag: "RestoreNote", ...edit },
            })
            .pipe(Effect.orDie);
        }
        return {
          noteId: note.noteId,
          text: textForModel(note),
          url: note.url ?? null,
          lastCheckedAt: note.lastCheckedAt,
          linkedNoteIds: linked,
          openLoop: openLoopForModel(note, yield* ownerTimeZone),
          changed: edit !== undefined,
        };
      }),
    }
  );
