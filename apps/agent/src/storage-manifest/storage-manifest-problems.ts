import type { Export, StorageEntry, Store } from "./storage-entry.ts";
import { storeLabelOf } from "./storage-entry.ts";

const isBlank = (text: string | undefined) =>
  text === undefined || text.trim() === "";

const exportProblems = (label: string, entryExport: Export) => {
  switch (entryExport.kind) {
    case "none": {
      return isBlank(entryExport.reason)
        ? [`${label} has no export and no reason`]
        : [];
    }
    case "fields": {
      return [
        ...(entryExport.fields.length === 0
          ? [`${label} exports only some fields and names none`]
          : []),
        ...(isBlank(entryExport.reason)
          ? [`${label} exports only some fields and gives no reason`]
          : []),
      ];
    }
    default: {
      return [];
    }
  }
};

const entryProblems = (entry: StorageEntry): readonly string[] => {
  const label = storeLabelOf(entry.store);
  const problems: string[] = [];
  const { content, forget, scope } = entry;
  if (content.kind === "fields" && content.fields.length === 0) {
    problems.push(`${label} names Owner content with no fields`);
  }
  if (content.kind === "fields" && forget.treatment === undefined) {
    problems.push(`${label} has Owner content and no Forget treatment`);
  }
  if (content.kind === "none" && isBlank(content.reason)) {
    problems.push(`${label} has no content and no reason`);
  }
  if (forget.treatment === "keep" && isBlank(forget.reason)) {
    problems.push(`${label} keeps its data and gives no reason`);
  }
  if (forget.treatment === "cancel" && forget.thenRow === undefined) {
    problems.push(
      `${label} cancels work and does not say what happens to the row`
    );
  }
  if (scope.kind === "global" && isBlank(scope.reason)) {
    problems.push(`${label} has a global scope and no reason`);
  }
  if (entry.store.kind === "external" && forget.treatment !== "keep") {
    problems.push(`${label} is external and must use the keep treatment`);
  }
  return [...problems, ...exportProblems(label, entry.export)];
};

const duplicateProblems = (entries: readonly StorageEntry[]) => {
  const seen = new Set<string>();
  return entries.flatMap(({ store }) => {
    const key = storeLabelOf(store);
    if (seen.has(key)) {
      return [`${storeLabelOf(store)} has more than one entry`];
    }
    seen.add(key);
    return [];
  });
};

export const storageManifestProblems = (
  entries: readonly StorageEntry[],
  foundStores: readonly Store[]
): readonly string[] => {
  const registered = new Set(entries.map(({ store }) => storeLabelOf(store)));
  const found = new Set(foundStores.map(storeLabelOf));
  const unregistered = foundStores
    .filter((store) => !registered.has(storeLabelOf(store)))
    .map((store) => `${storeLabelOf(store)} has no manifest entry`);
  const withoutStore = entries
    .filter(
      ({ store }) =>
        store.kind !== "external" && !found.has(storeLabelOf(store))
    )
    .map(({ store }) => `${storeLabelOf(store)} has an entry and no store`);
  return [
    ...unregistered,
    ...withoutStore,
    ...duplicateProblems(entries),
    ...entries.flatMap(entryProblems),
  ];
};
