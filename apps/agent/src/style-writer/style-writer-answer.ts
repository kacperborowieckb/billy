import { Schema } from "effect";

import { StyleChangeSchema } from "../profile/style-change.ts";

export const maxStyleChangesPerRun = 3;

export const StyleWriterAnswerSchema = Schema.Struct({
  changes: Schema.Array(StyleChangeSchema).pipe(
    Schema.check(Schema.isMaxLength(maxStyleChangesPerRun))
  ),
});

export type StyleWriterAnswer = typeof StyleWriterAnswerSchema.Type;
