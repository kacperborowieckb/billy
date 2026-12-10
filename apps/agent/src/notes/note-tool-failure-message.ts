import { Cause, Option } from "effect";

import { UnknownNotes } from "./unknown-notes.ts";

export const unknownNotesStart = "No Note of the Owner has the id ";

export const isUnknownNotesMessage = (message: string) =>
  message.startsWith(unknownNotesStart);

export const unknownNotesMessage = (
  noteIds: readonly string[],
  consequence: string
) =>
  `${unknownNotesStart}${noteIds.join(", ")}. ${consequence} Use a Note id that search_notes or capture_note returned.`;

export const unknownEditedNoteStart = "The Note to change does not exist: ";

export const isUnknownEditedNoteMessage = (message: string) =>
  message.startsWith(unknownEditedNoteStart);

export const unknownEditedNoteMessage = (noteId: string) =>
  `${unknownEditedNoteStart}${noteId}. Nothing was changed. Use a Note id that search_notes or capture_note returned.`;

export const noteToolFailureMessage = (
  cause: Cause.Cause<unknown>,
  messages: {
    readonly unknownNotesConsequence: string;
    readonly otherwise: string;
  }
) => {
  const error = Cause.findErrorOption(cause);
  return Option.isSome(error) && error.value instanceof UnknownNotes
    ? unknownNotesMessage(error.value.noteIds, messages.unknownNotesConsequence)
    : messages.otherwise;
};
