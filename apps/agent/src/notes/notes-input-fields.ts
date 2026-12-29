import { Schema } from "effect";

import { noteIdListSchema } from "./note-id-list-schema.ts";
import type { NoteOp } from "./notes-tool-names.ts";

export const noteOpField = <Op extends NoteOp>(op: Op) => Schema.Literal(op);

export const NoteIdSchema = Schema.String.pipe(
  Schema.check(Schema.isPattern(/\S/u))
);

export const noteIdField = NoteIdSchema.pipe(
  Schema.annotate({ description: "The id of the Note." })
);

export const noteTextField = Schema.String.pipe(
  Schema.check(Schema.isPattern(/\S/u)),
  Schema.annotate({
    description: "The whole text of the Note, in the Owner's words.",
  })
);

export const offsetField = Schema.Int.pipe(
  Schema.check(Schema.isGreaterThanOrEqualTo(0)),
  Schema.annotate({
    description:
      "How many to skip: the number that you already have. The default is 0.",
  })
);

export const linkedNoteIdsField = noteIdListSchema(
  "Ids of existing Notes to link to this Note."
);
