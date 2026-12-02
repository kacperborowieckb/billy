import { Cause, Option } from "effect";

import { UnknownNotes } from "./unknown-notes.ts";

const unknownNotesStart = "No Note of the Owner has the id ";

export const isUnknownNotesMessage = (message: string) =>
  message.startsWith(unknownNotesStart);

export const unknownNotesMessage = (
  noteIds: readonly string[],
  consequence: string
) =>
  `${unknownNotesStart}${noteIds.join(", ")}. ${consequence} Use a Note id that search_notes or capture_note returned.`;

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
