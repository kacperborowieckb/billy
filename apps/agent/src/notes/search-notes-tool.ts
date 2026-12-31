import { Effect, Schema } from "effect";

import { filesWith } from "../file/file-tool-names.ts";
import type { StoredFile, Files } from "../file/files.ts";
import { defaultFileSearchLimit } from "../file/find-files-tool.ts";
import { foundFile } from "../file/found-file.ts";
import { matchingPartsOf } from "../file/matching-parts.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { NoteToolServices } from "./note-tool-services.ts";
import { noteOpField } from "./notes-input-fields.ts";
import { notesToolName } from "./notes-tool-names.ts";
import type { RecalledNote } from "./notes.ts";
import { recalledNote } from "./recalled-note.ts";
import type { OwnerTimeZone } from "./recalled-note.ts";
import { wordsIn } from "./word-forms.ts";

export const notesNotSearchedMessage =
  "What the Owner kept and sent could not be searched. Tell the Owner that you could not look there.";

export const defaultSearchLimit = 5;
export const maxSearchLimit = 20;

const SearchNotesInput = Schema.Struct({
  op: noteOpField("search"),
  query: Schema.String.pipe(
    Schema.check(Schema.isPattern(/\S/u)),
    Schema.annotate({
      description:
        "Several keywords: names, places, and topics of the question, their synonyms, and the same words in the language that the text is likely in. Code also finds other forms of each word.",
    })
  ),
  limit: Schema.optionalKey(
    Schema.Int.pipe(
      Schema.check(Schema.isBetween({ minimum: 1, maximum: maxSearchLimit })),
      Schema.annotate({
        description: `How many Notes to return at most. The default is ${defaultSearchLimit}.`,
      })
    )
  ),
});

const foundNote = (note: RecalledNote, timeZone: OwnerTimeZone) => ({
  ...recalledNote(note, timeZone),
  lastCheckedAt: note.lastCheckedAt,
  linkedNotes: note.linkedNotes.map((linked) => recalledNote(linked, timeZone)),
  linkedNoteCount: note.linkedNoteCount,
});

const filePointer = (
  file: StoredFile,
  query: string,
  timeZone: OwnerTimeZone
) => ({
  ...foundFile(file, timeZone),
  matchingParts: matchingPartsOf(file.extract ?? "", query),
});

const notesText =
  "{query, limit?}: find what the Owner kept or told you before. Notes with every keyword come first. The ones after them can be about another topic.";

const filesText = `It also gives the matching Files of the Owner, with no text of them. When a File can hold the answer, call ${filesWith("read")} with its fileId and the first of its matchingParts, or with no part when the list is empty.`;

export interface SearchNotesServices extends NoteToolServices {
  readonly files?: Pick<Files["Service"], "find">;
}

export const searchNotesTool = (
  { notes, files, ownerTimeZone, progress, redactor }: SearchNotesServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: notesToolName,
      description:
        files === undefined ? notesText : `${notesText} ${filesText}`,
      inputSchema: SearchNotesInput,
      callClass: "Read",
      failureMessage: notesNotSearchedMessage,
      work: ({ query, limit }) =>
        Effect.gen(function* searchNotesWork() {
          const timeZone = yield* ownerTimeZone;
          const foundNotes = yield* notes.searchWordForms({
            query,
            limit: limit ?? defaultSearchLimit,
          });
          const found = {
            notes: foundNotes.map((note) => foundNote(note, timeZone)),
          };
          if (files === undefined) {
            return found;
          }
          const foundFiles =
            wordsIn(query).length === 0
              ? []
              : yield* files.find({ query, limit: defaultFileSearchLimit });
          return {
            ...found,
            files: foundFiles.map((file) => filePointer(file, query, timeZone)),
          };
        }),
    }
  );
