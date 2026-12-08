import { Effect } from "effect";

import type { LabelledRecord } from "../approval/deciding-values.ts";
import { titleLineOf } from "../receipt/target-label.ts";
import type { Notes } from "./notes.ts";

export const noteRecordsOf = (notes: Notes["Service"]) =>
  notes.texts.pipe(
    Effect.map((stored): readonly LabelledRecord[] =>
      stored.map(({ noteId, text }) => ({
        recordId: noteId,
        labels: [titleLineOf(text)],
      }))
    )
  );
