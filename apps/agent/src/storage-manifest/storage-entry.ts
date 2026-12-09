export const databases = ["personal-agent", "mcp-hub", "directory"] as const;

export type Database = (typeof databases)[number];

export const keyValueStores = ["personal-agent", "mcp-hub"] as const;

export type KeyValueStore = (typeof keyValueStores)[number];

export type Store =
  | {
      readonly kind: "table";
      readonly database: Database;
      readonly name: string;
    }
  | {
      readonly kind: "key-prefix";
      readonly durableObject: KeyValueStore;
      readonly prefix: string;
    }
  | {
      readonly kind: "r2-prefix";
      readonly binding: string;
      readonly prefix: string;
    }
  | { readonly kind: "binding"; readonly name: string }
  | { readonly kind: "external"; readonly name: string };

export type Scope =
  | { readonly kind: "owner-column"; readonly column: string }
  | { readonly kind: "durable-object-per-owner" }
  | { readonly kind: "key-prefix" }
  | { readonly kind: "global"; readonly reason: string };

export type Content =
  | { readonly kind: "fields"; readonly fields: readonly string[] }
  | { readonly kind: "none"; readonly reason: string };

export const treatments = ["delete", "redact", "cancel", "keep"] as const;

export type Treatment = (typeof treatments)[number];

export const rowEndings = ["delete", "redact"] as const;

export type RowEnding = (typeof rowEndings)[number];

export interface RowKindTreatment {
  readonly rowKind: string;
  readonly treatment: Treatment;
}

export interface Forget {
  readonly treatment?: Treatment | undefined;
  readonly findBy: readonly string[];
  readonly reason?: string | undefined;
  readonly thenRow?: RowEnding | undefined;
  readonly rowKindTreatments?: readonly RowKindTreatment[] | undefined;
}

export type Export =
  | { readonly kind: "rows" }
  | { readonly kind: "objects" }
  | {
      readonly kind: "fields";
      readonly fields: readonly string[];
      readonly reason: string;
    }
  | { readonly kind: "none"; readonly reason: string };

export interface StorageEntry {
  readonly store: Store;
  readonly scope: Scope;
  readonly content: Content;
  readonly forget: Forget;
  readonly export: Export;
}

export const storeLabelOf = (store: Store) => {
  switch (store.kind) {
    case "table": {
      return `table ${store.database}/${store.name}`;
    }
    case "key-prefix": {
      return `key prefix ${store.durableObject}/${store.prefix}`;
    }
    case "r2-prefix": {
      return `R2 prefix ${store.binding}/${store.prefix}`;
    }
    case "binding": {
      return `binding ${store.name}`;
    }
    case "external": {
      return `external ${store.name}`;
    }
    default: {
      return store satisfies never;
    }
  }
};
