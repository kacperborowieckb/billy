import type {
  Content,
  Database,
  Export,
  Forget,
  KeyValueStore,
  RowEnding,
  RowKindTreatment,
  Scope,
  StorageEntry,
} from "./storage-entry.ts";

export const ownerContent = (...fields: readonly string[]): Content => ({
  kind: "fields",
  fields,
});

export const noOwnerContent = (reason: string): Content => ({
  kind: "none",
  reason,
});

export const deleteRows = (...findBy: readonly string[]): Forget => ({
  treatment: "delete",
  findBy,
});

export const redactRows = (...findBy: readonly string[]): Forget => ({
  treatment: "redact",
  findBy,
});

export const redactRowsExcept = (
  rowKindTreatments: readonly RowKindTreatment[],
  ...findBy: readonly string[]
): Forget => ({ treatment: "redact", findBy, rowKindTreatments });

export const cancelThen = (
  thenRow: RowEnding,
  ...findBy: readonly string[]
): Forget => ({ treatment: "cancel", findBy, thenRow });

export const keepBecause = (reason: string): Forget => ({
  treatment: "keep",
  findBy: [],
  reason,
});

export const exportRows: Export = { kind: "rows" };

export const exportObjects: Export = { kind: "objects" };

export const exportOnlyFields = (
  reason: string,
  ...fields: readonly string[]
): Export => ({ kind: "fields", fields, reason });

export const exportNone = (reason: string): Export => ({
  kind: "none",
  reason,
});

export const perOwnerObject: Scope = { kind: "durable-object-per-owner" };

export const ownerColumn = (column: string): Scope => ({
  kind: "owner-column",
  column,
});

export const globalBecause = (reason: string): Scope => ({
  kind: "global",
  reason,
});

export const tableEntry = (
  database: Database,
  name: string,
  rest: Omit<StorageEntry, "store">
): StorageEntry => ({ store: { kind: "table", database, name }, ...rest });

export const keyPrefixEntry = (
  durableObject: KeyValueStore,
  prefix: string,
  rest: Omit<StorageEntry, "store">
): StorageEntry => ({
  store: { kind: "key-prefix", durableObject, prefix },
  ...rest,
});

export const r2PrefixEntry = (
  binding: string,
  prefix: string,
  rest: Omit<StorageEntry, "store">
): StorageEntry => ({
  store: { kind: "r2-prefix", binding, prefix },
  ...rest,
});

export const bindingEntry = (
  name: string,
  rest: Omit<StorageEntry, "store">
): StorageEntry => ({ store: { kind: "binding", name }, ...rest });

export const externalEntry = (
  name: string,
  rest: Omit<StorageEntry, "store">
): StorageEntry => ({ store: { kind: "external", name }, ...rest });
