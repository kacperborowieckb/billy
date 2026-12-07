import type { JSONValue } from "ai";
import { DateTime } from "effect";

import type { Note } from "./notes.ts";
import type { OpenLoop } from "./open-loop.ts";

const openLoopStateOf = (openLoop: OpenLoop | undefined): JSONValue =>
  openLoop === undefined
    ? null
    : {
        state: openLoop._tag,
        kind: openLoop.kind,
        reason: openLoop._tag === "Closed" ? openLoop.reason : null,
        dueAt:
          openLoop.dueAt === undefined
            ? null
            : DateTime.formatIso(openLoop.dueAt),
      };

export const noteTargetState = (note: Note): JSONValue => ({
  noteId: note.noteId,
  text: note.text,
  url: note.url ?? null,
  openLoop: openLoopStateOf(note.openLoop),
});
