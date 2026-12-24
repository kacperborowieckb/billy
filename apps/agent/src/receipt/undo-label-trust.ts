import { Effect, Option } from "effect";

import { routineIdsOfEntryChanges } from "../routine/entry-state.ts";
import type { InverseServices } from "./undo-inverse-state.ts";
import type { UndoInverse } from "./undo-inverse.ts";
import { changedMutesOf } from "./undo-target-label.ts";

type LabelTrustServices = Pick<InverseServices, "notes" | "routines">;

const hasUntrustedNote = (
  { notes }: LabelTrustServices,
  noteIds: readonly string[]
) =>
  notes
    .byIds(noteIds)
    .pipe(
      Effect.map((found) =>
        found.some(({ trustLevel }) => trustLevel === "untrusted")
      )
    );

const hasUntrustedRoutine = (
  { routines }: LabelTrustServices,
  routineIds: readonly string[]
) =>
  Effect.forEach(routineIds, routines.byId).pipe(
    Effect.map((found) =>
      found.some(Option.exists(({ trustLevel }) => trustLevel === "untrusted"))
    )
  );

export const isUndoLabelUntrusted = (
  services: LabelTrustServices,
  inverse: UndoInverse
): Effect.Effect<boolean, unknown> => {
  switch (inverse._tag) {
    case "RemoveNote": {
      return Effect.succeed(inverse.after.trustLevel === "untrusted");
    }
    case "RestoreNote": {
      return Effect.succeed(inverse.earlier.trustLevel === "untrusted");
    }
    case "ReopenOpenLoop": {
      return hasUntrustedNote(services, [inverse.noteId]);
    }
    case "RestoreReplacedNote": {
      return hasUntrustedNote(services, [
        inverse.noteId,
        inverse.replacedByNoteId,
      ]);
    }
    case "RestorePreference": {
      return inverse.key === "muted_proactive_messages"
        ? hasUntrustedNote(services, changedMutesOf(inverse).openLoopIds)
        : Effect.succeed(false);
    }
    case "DeleteRoutine":
    case "RestoreRoutine": {
      return hasUntrustedRoutine(services, [inverse.routineId]);
    }
    case "RestoreEntries": {
      return hasUntrustedRoutine(
        services,
        routineIdsOfEntryChanges(inverse.changes)
      );
    }
    default: {
      return Effect.succeed(false);
    }
  }
};
