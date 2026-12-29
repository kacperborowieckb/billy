import { Effect, Schema } from "effect";

import { recordedTool } from "../personal-agent/recorded-tool.ts";
import { noteToolFailureMessage } from "./note-tool-failure-message.ts";
import type { NoteToolServices } from "./note-tool-services.ts";
import { noteIdField, noteOpField, offsetField } from "./notes-input-fields.ts";
import { notesToolName } from "./notes-tool-names.ts";
import { recalledNote } from "./recalled-note.ts";

export const linkedNotesNotListedMessage =
  "The linked Notes could not be listed. Tell the Owner that you could not look in your Notes.";

const ListLinkedNotesInput = Schema.Struct({
  op: noteOpField("linked"),
  noteId: noteIdField,
  offset: Schema.optionalKey(offsetField),
});

export const listLinkedNotesTool = (
  { notes, ownerTimeZone, progress, redactor }: NoteToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: notesToolName,
      description:
        "{noteId, offset?}: the Notes that are linked to one Note, newest link first.",
      inputSchema: ListLinkedNotesInput,
      callClass: "Read",
      failureMessage: (cause) =>
        noteToolFailureMessage(cause, {
          unknownNotesConsequence: "Nothing was listed.",
          otherwise: linkedNotesNotListedMessage,
        }),
      work: ({ noteId, offset }) =>
        Effect.all({
          page: notes.listLinked(noteId, offset ?? 0),
          timeZone: ownerTimeZone,
        }).pipe(
          Effect.map(
            ({ page: { linkedNotes, linkedNoteCount }, timeZone }) => ({
              linkedNotes: linkedNotes.map((linked) =>
                recalledNote(linked, timeZone)
              ),
              linkedNoteCount,
            })
          )
        ),
    }
  );
