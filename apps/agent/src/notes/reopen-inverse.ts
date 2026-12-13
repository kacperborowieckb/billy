import { DateTime } from "effect";

import type { UndoInverse } from "../receipt/undo-inverse.ts";
import type { OpenLoopClose } from "./open-loop-store.ts";
import type { OpenLoop } from "./open-loop.ts";

type ReopenInverse = Extract<UndoInverse, { _tag: "ReopenOpenLoop" }>;

const storedOpenLoopFields = ({ kind, dueAt }: OpenLoop) => ({
  kind,
  ...(dueAt === undefined ? {} : { dueAt: DateTime.formatIso(dueAt) }),
});

export const reopenInverseOf = ({
  note: { noteId, openLoop, lastCheckedAt },
  openedAs,
}: OpenLoopClose): ReopenInverse | undefined =>
  openedAs === undefined || openLoop?._tag !== "Closed"
    ? undefined
    : {
        _tag: "ReopenOpenLoop",
        noteId,
        earlier: storedOpenLoopFields(openedAs),
        closed: {
          ...storedOpenLoopFields(openLoop),
          reason: openLoop.reason,
          checkedAt: lastCheckedAt,
        },
      };
