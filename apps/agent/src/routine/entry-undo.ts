import { Effect, Option } from "effect";

import type { ChangeUndos } from "../receipt/change-undos.ts";
import type { EntryChange, EntryRecord } from "./entry-state.ts";
import type { Routines } from "./routines.ts";

interface EntryUndoServices {
  readonly routines: Routines["Service"];
  readonly undos: ChangeUndos["Service"];
}

interface UndoCall {
  readonly eventId: string;
  readonly toolCallId: string;
}

export const entryRecordsOf = (
  routines: Routines["Service"],
  entryIds: readonly string[]
) =>
  Effect.forEach(entryIds, routines.entryRecordOf).pipe(
    Effect.map((records) =>
      records.flatMap((record) => (Option.isSome(record) ? [record.value] : []))
    )
  );

export const recordEntryUndo = Effect.fnUntraced(function* recordEntryUndo(
  { routines, undos }: EntryUndoServices,
  { eventId, toolCallId }: UndoCall,
  {
    entryIds,
    earlier = [],
  }: {
    readonly entryIds: readonly string[];
    readonly earlier?: readonly EntryRecord[];
  }
) {
  if (entryIds.length === 0) {
    return;
  }
  const after = yield* entryRecordsOf(routines, entryIds);
  const changes = entryIds.map((entryId): EntryChange => {
    const before = earlier.find(({ row }) => row.entryId === entryId);
    const current = after.find(({ row }) => row.entryId === entryId);
    return {
      entryId,
      ...(before === undefined ? {} : { earlier: before }),
      ...(current === undefined ? {} : { after: current }),
    };
  });
  yield* undos
    .record({
      eventId,
      toolCallId,
      inverse: { _tag: "RestoreEntries", changes },
    })
    .pipe(Effect.orDie);
});
