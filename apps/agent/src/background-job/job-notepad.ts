import { Schema } from "effect";

export const NotepadOf = (maxCharacters: number) =>
  Schema.String.pipe(
    Schema.check(Schema.isMaxLength(maxCharacters)),
    Schema.annotate({
      description: `Everything that the next step must know: what you found, with the ids of Notes and Files, and what is still to do. The next step sees only the goal and this notepad. At most ${maxCharacters} characters.`,
    })
  );
