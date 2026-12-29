import { Effect, Schema } from "effect";

import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { NoteToolServices } from "./note-tool-services.ts";
import { noteOpField, offsetField } from "./notes-input-fields.ts";
import { notesToolName } from "./notes-tool-names.ts";
import type { OpenLoopPage } from "./open-loop-store.ts";
import { recalledNote } from "./recalled-note.ts";

export const openLoopsNotListedMessage =
  "The Open Loops could not be listed. Tell the Owner that you could not look in your Notes.";

export const openLoopsPerPage = 10;

const nextOffsetOf = (offset: number, page: OpenLoopPage) => {
  const next = offset + page.notes.length;
  return page.notes.length > 0 && next < page.openLoopCount ? next : null;
};

const ListOpenLoopsInput = Schema.Struct({
  op: noteOpField("open_loops"),
  offset: Schema.optionalKey(offsetField),
});

export const listOpenLoopsTool = (
  { notes, ownerTimeZone, progress, redactor }: NoteToolServices,
  eventId: string
) =>
  recordedTool(
    { eventId, progress, redactor },
    {
      name: notesToolName,
      description:
        "{offset?}: what is open, left to do, or due, with the earliest due first.",
      inputSchema: ListOpenLoopsInput,
      callClass: "Read",
      failureMessage: openLoopsNotListedMessage,
      work: ({ offset = 0 }) =>
        Effect.all({
          page: notes.listOpenLoops({ offset, limit: openLoopsPerPage }),
          timeZone: ownerTimeZone,
        }).pipe(
          Effect.map(({ page, timeZone }) => ({
            openLoops: page.notes.map((note) => ({
              ...recalledNote(note, timeZone),
              lastCheckedAt: note.lastCheckedAt,
            })),
            openLoopCount: page.openLoopCount,
            nextOffset: nextOffsetOf(offset, page),
          }))
        ),
    }
  );
