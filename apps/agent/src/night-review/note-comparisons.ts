import { Effect } from "effect";

import { estimatedTokensOf } from "../model-gateway/estimated-tokens.ts";
import { positionOfNote, Notes } from "../notes/notes.ts";
import type { Note, NotePosition } from "../notes/notes.ts";
import {
  defaultSearchLimit,
  maxSearchLimit,
} from "../notes/search-notes-tool.ts";

export interface NoteRange {
  readonly after: NotePosition | undefined;
  readonly through: NotePosition | undefined;
}

export interface ComparedNote {
  readonly note: Note;
  readonly similar: readonly Note[];
}

interface ComparisonLimits {
  readonly range: NoteRange;
  readonly tokensLeft: number;
  readonly alreadyRead: ReadonlySet<string>;
}

export const nextNoteComparisons = Effect.fnUntraced(
  function* nextNoteComparisons({
    range,
    tokensLeft,
    alreadyRead,
  }: ComparisonLimits) {
    const notes = yield* Notes;
    const read = new Set(alreadyRead);
    const compared: ComparedNote[] = [];
    let end = range.after;
    let tokens = 0;
    for (const note of yield* notes.changedAfter({
      ...range,
      trustLevel: "owner",
      limit: maxSearchLimit,
    })) {
      const similar = yield* notes.similarTo(note, defaultSearchLimit);
      if (similar.length > 0) {
        const newNotes = [note, ...similar].filter(
          ({ noteId }) => !read.has(noteId)
        );
        tokens += estimatedTokensOf(
          newNotes.map(({ text }) => text).join("\n")
        );
        if (tokens > tokensLeft && compared.length > 0) {
          break;
        }
        for (const { noteId } of newNotes) {
          read.add(noteId);
        }
        compared.push({ note, similar });
      }
      end = positionOfNote(note);
    }
    return { compared, end };
  }
);
