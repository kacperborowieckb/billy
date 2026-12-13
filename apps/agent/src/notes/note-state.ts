import { Schema } from "effect";

import { trustLevels } from "../personal-agent/storage-values.ts";
import type { Note } from "./notes.ts";
import { isSameOpenLoop, StoredOpenLoopSchema } from "./open-loop.ts";

export const NoteStateSchema = Schema.Struct({
  text: Schema.String,
  trustLevel: Schema.Literals(trustLevels),
  openLoop: Schema.optionalKey(StoredOpenLoopSchema),
});

export type NoteState = typeof NoteStateSchema.Type;

const NoteLinkSchema = Schema.Struct({
  noteId: Schema.String,
  createdAt: Schema.String,
});

export type NoteLink = typeof NoteLinkSchema.Type;

export const NoteEditSchema = Schema.Struct({
  noteId: Schema.String,
  earlier: NoteStateSchema,
  after: Schema.Struct({
    ...NoteStateSchema.fields,
    checkedAt: Schema.String,
  }),
  addedLinks: Schema.Array(NoteLinkSchema),
  removedLinks: Schema.Array(NoteLinkSchema),
});

export type NoteEdit = typeof NoteEditSchema.Type;

export const NoteCaptureSchema = Schema.Struct({
  noteId: Schema.String,
  after: Schema.Struct({
    ...NoteStateSchema.fields,
    checkedAt: Schema.String,
  }),
  links: Schema.Array(NoteLinkSchema),
});

export type NoteCapture = typeof NoteCaptureSchema.Type;

export const NoteReplacementSchema = Schema.Struct({
  noteId: Schema.String,
  text: Schema.String,
  replacedByNoteId: Schema.String,
  replacingText: Schema.String,
  replacingCheckedAt: Schema.String,
  addedLinks: Schema.Array(NoteLinkSchema),
});

export type NoteReplacement = typeof NoteReplacementSchema.Type;

export const noteStateOf = ({
  text,
  trustLevel,
  openLoop,
}: Note): NoteState => ({
  text,
  trustLevel,
  ...(openLoop === undefined ? {} : { openLoop }),
});

export const isNoteInState = (note: Note, state: NoteState) =>
  note.text === state.text &&
  note.trustLevel === state.trustLevel &&
  (note.openLoop === undefined || state.openLoop === undefined
    ? note.openLoop === state.openLoop
    : isSameOpenLoop(note.openLoop, state.openLoop));
