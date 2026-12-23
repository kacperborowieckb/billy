import type { ForgetScope } from "./forget-plan.ts";
import type { ScannedRow } from "./reference-scan.ts";

export const rowsByStore = (
  rows: readonly ScannedRow[]
): ForgetScope["storeRows"] => {
  const byStore = new Map<string, number[]>();
  for (const { store, rowId } of rows) {
    byStore.set(store, [...(byStore.get(store) ?? []), rowId]);
  }
  return [...byStore.entries()].map(([store, rowIds]) => ({ store, rowIds }));
};

export const mergedRows = (
  scope: ForgetScope,
  addedRows: ForgetScope["storeRows"]
) => {
  const byStore = new Map<string, Set<number>>();
  for (const { store, rowIds } of [...scope.storeRows, ...addedRows]) {
    const known = byStore.get(store) ?? new Set<number>();
    for (const rowId of rowIds) {
      known.add(rowId);
    }
    byStore.set(store, known);
  }
  return byStore;
};
