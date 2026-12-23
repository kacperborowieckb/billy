import { Effect } from "effect";

import { Files } from "../file/files.ts";
import { recordIdsOf } from "../trigger/condition-check.ts";
import type { ScriptRunResult } from "../trigger/condition-check.ts";

export const recordReads = Effect.fnUntraced(function* recordReads(
  recordRunReads: (
    recordIds: readonly string[],
    eventId: string
  ) => Effect.Effect<void>,
  {
    frozen,
    handedOutRecordIds,
  }: Extract<ScriptRunResult, { readonly _tag: "Ran" | "Failed" }>,
  eventId: string
) {
  yield* recordRunReads(handedOutRecordIds, eventId);
  yield* (yield* Files).recordTextReadsOfRecords(recordIdsOf(frozen), eventId);
});
