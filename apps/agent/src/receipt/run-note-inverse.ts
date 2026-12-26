import { Effect } from "effect";

import { closedOpenLoopOf, openOpenLoopOf } from "./undo-inverse-state.ts";
import type { InverseServices, NoteInverse } from "./undo-inverse-state.ts";

export const runNoteInverse = (
  notes: InverseServices["notes"],
  eventId: string,
  inverse: NoteInverse
): Effect.Effect<boolean, unknown> => {
  switch (inverse._tag) {
    case "ReopenOpenLoop": {
      return notes
        .reopenOpenLoop({
          ...closedOpenLoopOf(inverse),
          eventId,
          earlier: openOpenLoopOf(inverse),
        })
        .pipe(Effect.map(({ _tag }) => _tag === "Reopened"));
    }
    case "RestoreNote": {
      return notes.restoreIfUnchanged(inverse, eventId);
    }
    case "RemoveNote": {
      return notes.removeIfUnchanged(inverse, eventId);
    }
    case "RestoreReplacedNote": {
      return notes.restoreReplacedIfUnchanged(inverse, eventId);
    }
    default: {
      return inverse satisfies never;
    }
  }
};
