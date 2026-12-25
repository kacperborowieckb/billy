import { DateTime } from "effect";

import type { UndoInverse } from "../receipt/undo-inverse.ts";
import type { OpenLoopClose } from "./open-loop-store.ts";
import type { OpenLoop } from "./open-loop.ts";

type ReopenInverse = Extract<UndoInverse, { _tag: "ReopenOpenLoop" }>;

const storedOpenLoopFields = ({ kind, dueAt }: OpenLoop) => ({
  kind,
  ...(dueAt === undefined ? {} : { dueAt: DateTime.formatIso(dueAt) }),
});

type ReopenPart = Omit<ReopenInverse, "_tag" | "more">;

const partsOfClose = ({
  note: { noteId, openLoop, lastCheckedAt },
  openedAs,
}: OpenLoopClose): readonly ReopenPart[] =>
  openedAs === undefined || openLoop?._tag !== "Closed"
    ? []
    : [
        {
          noteId,
          earlier: storedOpenLoopFields(openedAs),
          closed: {
            ...storedOpenLoopFields(openLoop),
            reason: openLoop.reason,
            checkedAt: lastCheckedAt,
          },
        },
      ];

export const reopenInverseOf = (
  closes: readonly OpenLoopClose[]
): ReopenInverse | undefined => {
  const [first, ...more] = closes.flatMap(partsOfClose);
  return first === undefined
    ? undefined
    : {
        _tag: "ReopenOpenLoop",
        ...first,
        ...(more.length === 0 ? {} : { more }),
      };
};
