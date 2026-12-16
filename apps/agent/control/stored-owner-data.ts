import { Effect } from "effect";

import { ownerObjectPrefixOf } from "../src/file/file-object-key.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { storeLabelOf } from "../src/storage-manifest/storage-entry.ts";
import type {
  KeyValueStore,
  StorageEntry,
} from "../src/storage-manifest/storage-entry.ts";
import { storageManifest } from "../src/storage-manifest/storage-manifest.ts";
import { localBindingsOf } from "./local-worker.ts";
import type { InspectableWorker } from "./local-worker.ts";

export interface StoredInStore {
  readonly store: string;
  readonly items: readonly string[];
}

const bindingOf = {
  "personal-agent": "PERSONAL_AGENT",
  "mcp-hub": "MCP_HUB",
} as const satisfies Record<KeyValueStore, string>;

interface OwnerInWorker {
  readonly worker: InspectableWorker;
  readonly ownerId: string;
}

const rowsInObject = async (
  { worker, ownerId }: OwnerInWorker,
  durableObject: KeyValueStore,
  table: string
) => {
  const storage = await worker.getDurableObjectStorage(
    bindingOf[durableObject],
    { name: ownerId }
  );
  const tables = await storage.exec(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
    table
  );
  return tables.length === 0 ? [] : storage.exec(`SELECT * FROM "${table}"`);
};

const rowsInDirectory = async (
  { worker, ownerId }: OwnerInWorker,
  table: string,
  column: string
) => {
  const { DIRECTORY } = await localBindingsOf(worker);
  const { results } = await DIRECTORY.prepare(
    `SELECT * FROM "${table}" WHERE "${column}" = ?`
  )
    .bind(ownerId)
    .all();
  return results;
};

const objectKeys = async ({ worker, ownerId }: OwnerInWorker) => {
  const { FILES } = await localBindingsOf(worker);
  const { objects } = await FILES.list({
    prefix: ownerObjectPrefixOf(OwnerIdSchema.make(ownerId)),
  });
  return objects.map(({ key }) => key);
};

const noItems: Promise<readonly unknown[] | undefined> =
  Promise.resolve(undefined);

const itemsOf = (
  owner: OwnerInWorker,
  { store, scope }: StorageEntry
): Promise<readonly unknown[] | undefined> => {
  if (store.kind === "r2-prefix") {
    return objectKeys(owner);
  }
  if (store.kind !== "table") {
    return noItems;
  }
  if (store.database === "directory") {
    return scope.kind === "owner-column"
      ? rowsInDirectory(owner, store.name, scope.column)
      : noItems;
  }
  return rowsInObject(owner, store.database, store.name);
};

export const storedOwnerData = (owner: OwnerInWorker) =>
  Effect.promise(async () => {
    const stored: StoredInStore[] = [];
    for (const entry of storageManifest) {
      // oxlint-disable-next-line no-await-in-loop
      const items = await itemsOf(owner, entry);
      if (items !== undefined) {
        stored.push({
          store: storeLabelOf(entry.store),
          items: items.map((item) => JSON.stringify(item)),
        });
      }
    }
    return stored;
  });
