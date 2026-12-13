import { Schema } from "effect";

export const ReplaceNoteSchema = Schema.Struct({
  kind: Schema.Literal("replace"),
  note: Schema.String,
  replacedBy: Schema.String,
});

export type ReplaceNote = typeof ReplaceNoteSchema.Type;

export const replaceNoteAnswerForm =
  '{"kind": "replace", "note": "...", "replacedBy": "..."} with the id of the note that is no longer needed and the id of the note that stands for it';

export const replaceNoteInstructions = (maxReplaces: number) => [
  "The field noteComparisons names the notes to compare: each entry has one note and the similarNotes that a search for its words found. Most of them only share words and need no change. Compare a note only with its own similarNotes.",
  "Replace a note when the other note already holds everything that is still true in it: both say the same thing, also in other words or in another language, or the other note is a later version of the same fact with a new value, such as a new code, address, or date. Billy then no longer finds the replaced note, so a detail that only it holds is lost for the Owner.",
  "Do not replace a note that holds a detail that the other note does not hold and that can still be true, such as a name, a date, an amount, a place, a link, or a reason. This is true also when most of the two notes is the same. You cannot merge two notes or write a new one.",
  "Do not replace a note when the two can be about different people, things, or events, also when a name is the same: two people with the name Ana, two visits, or two payments. A thing that happened stays true after a later one happens.",
  "The fields keptAt and changedAt give the local time when a note was kept and last changed. When two notes give different values for the same fact, only the later one can stand. When you do not know which one is true now, change nothing.",
  `Make at most ${maxReplaces} changes of the kind replace, the clearest ones.`,
];
