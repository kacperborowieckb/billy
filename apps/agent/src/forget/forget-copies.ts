import { Effect } from "effect";

import { briefsQuotingTurns } from "../reminder-check/reminder-check-forget.ts";
import { keepOnlyPickedRows } from "./forget-picked-rows.ts";
import type { PickedIds } from "./forget-picked-rows.ts";
import { scanForIds, scanForTurns } from "./reference-scan.ts";
import type { ReferenceScan, ScannedRow } from "./reference-scan.ts";
import {
  finishedApprovals,
  openApprovals,
  openEvents,
  rowIdsInStates,
} from "./rows-in-states.ts";
import { sortedUnique } from "./sorted-unique.ts";

const storeRowsOf = (rows: readonly ScannedRow[]) => {
  const byStore = new Map<string, Set<number>>();
  for (const { store, rowId } of rows) {
    byStore.set(store, (byStore.get(store) ?? new Set()).add(rowId));
  }
  return [...byStore.entries()]
    .toSorted(([first], [second]) => first.localeCompare(second))
    .map(([store, rowIds]) => ({
      store,
      rowIds: [...rowIds].toSorted((first, second) => first - second),
    }));
};

export const pickedStoreRows = Effect.fnUntraced(function* pickedStoreRows(
  rows: readonly ScannedRow[],
  picked: PickedIds
) {
  const byStore = new Map(
    storeRowsOf(rows).map(({ store, rowIds }) => [store, new Set(rowIds)])
  );
  yield* keepOnlyPickedRows(byStore, picked);
  return [...byStore.entries()]
    .filter(([, rowIds]) => rowIds.size > 0)
    .map(([store, rowIds]) => ({
      store,
      rowIds: [...rowIds].toSorted((first, second) => first - second),
    }));
});

const turnsOf = (sourceTurns: readonly string[], rows: readonly ScannedRow[]) =>
  sortedUnique([
    ...sourceTurns,
    ...rows.flatMap(({ turnEventId }) =>
      turnEventId === undefined ? [] : [turnEventId]
    ),
  ]);

export const withoutItsTurn = (row: ScannedRow): ScannedRow => ({
  ...row,
  turnEventId: undefined,
});

export interface CopySeed extends Omit<ReferenceScan, "ids"> {
  readonly sourceTurns: readonly string[];
  readonly idCopies: readonly ScannedRow[];
}

const copiesWithOpenItemsOf = Effect.fnUntraced(
  function* copiesWithOpenItemsOf({
    sourceTurns,
    idCopies,
    previewEventIds,
    forgottenJobIds,
  }: CopySeed) {
    const searchedIds = new Set<string>();
    const copies = [...idCopies];
    while (true) {
      const turnEventIds = turnsOf(sourceTurns, copies).filter(
        (eventId) => !previewEventIds.includes(eventId)
      );
      const rows = [
        ...copies,
        ...(yield* scanForTurns({
          ids: turnEventIds,
          previewEventIds,
          forgottenJobIds,
        })),
      ];
      const unsearchedIds = [
        ...(yield* rowIdsInStates(openApprovals, rows)),
        ...(yield* rowIdsInStates(openEvents, rows)),
      ].filter((id) => !searchedIds.has(id));
      if (unsearchedIds.length === 0) {
        return { turnEventIds, rows };
      }
      for (const id of unsearchedIds) {
        searchedIds.add(id);
      }
      for (const copy of yield* scanForIds({
        ids: unsearchedIds,
        previewEventIds,
        forgottenJobIds,
      })) {
        copies.push(copy);
      }
    }
  }
);

const turnsNamingFinishedApprovalsOf = Effect.fnUntraced(
  function* turnsNamingFinishedApprovalsOf(
    rows: readonly ScannedRow[],
    scan: Omit<ReferenceScan, "ids">
  ) {
    const namingRows = yield* scanForIds({
      ...scan,
      ids: yield* rowIdsInStates(finishedApprovals, rows),
    });
    return turnsOf([], namingRows);
  }
);

export const copiesWithOneStepOfNamingTurnsOf = Effect.fnUntraced(
  function* copiesWithOneStepOfNamingTurnsOf(seed: CopySeed) {
    const plan = yield* copiesWithOpenItemsOf(seed);
    const namingTurns = [
      ...(yield* turnsNamingFinishedApprovalsOf(plan.rows, {
        previewEventIds: seed.previewEventIds,
        forgottenJobIds: seed.forgottenJobIds,
      })),
      ...(yield* briefsQuotingTurns(plan.turnEventIds)),
    ];
    if (namingTurns.every((eventId) => plan.turnEventIds.includes(eventId))) {
      return plan;
    }
    return yield* copiesWithOpenItemsOf({
      ...seed,
      sourceTurns: [...seed.sourceTurns, ...namingTurns],
    });
  }
);
