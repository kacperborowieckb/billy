import type { Effect } from "effect";
import { DateTime } from "effect";

import type { Notes } from "../notes/notes.ts";
import type { Schedules } from "../schedule/schedules.ts";
import type { UndoInverse } from "./undo-inverse.ts";

export interface InverseServices {
  readonly schedules: Schedules["Service"];
  readonly notes: Notes["Service"];
}

const openLoopFieldsOf = ({
  kind,
  dueAt,
}: {
  readonly kind: string;
  readonly dueAt?: string | undefined;
}) => ({
  kind,
  ...(dueAt === undefined ? {} : { dueAt: DateTime.makeUnsafe(dueAt) }),
});

export const closedOpenLoopOf = (
  inverse: Extract<UndoInverse, { _tag: "ReopenOpenLoop" }>
) => ({
  noteId: inverse.noteId,
  closedCheckedAt: inverse.closed.checkedAt,
  closed: {
    _tag: "Closed" as const,
    reason: inverse.closed.reason,
    ...openLoopFieldsOf(inverse.closed),
  },
});

export const openOpenLoopOf = (
  inverse: Extract<UndoInverse, { _tag: "ReopenOpenLoop" }>
) => ({ _tag: "Open" as const, ...openLoopFieldsOf(inverse.earlier) });

export const isInverseStillValid = (
  { schedules, notes }: InverseServices,
  inverse: UndoInverse
): Effect.Effect<boolean, unknown> => {
  switch (inverse._tag) {
    case "CancelSchedule": {
      return schedules.isUnchangedSinceSet(inverse);
    }
    case "ReopenOpenLoop": {
      return notes.isUnchangedSinceClose(closedOpenLoopOf(inverse));
    }
    default: {
      return inverse satisfies never;
    }
  }
};
