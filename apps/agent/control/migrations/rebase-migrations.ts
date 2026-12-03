import { applyDelta, deltaBetween, tablesTouchedBy } from "./snapshot-delta.ts";
import type { Snapshot } from "./snapshot-delta.ts";

export interface MigrationFolder {
  readonly folder: string;
  readonly snapshot: Snapshot;
  readonly sql?: string;
}

export interface RebasedMigration {
  readonly previousFolder: string;
  readonly folder: string;
  readonly snapshot: Snapshot;
}

export class MigrationRebaseConflictError extends Error {
  override name = "MigrationRebaseConflictError";
}

const timestampLength = 14;

const folderTimestampOf = (folder: string) =>
  Date.UTC(
    Number(folder.slice(0, 4)),
    Number(folder.slice(4, 6)) - 1,
    Number(folder.slice(6, 8)),
    Number(folder.slice(8, 10)),
    Number(folder.slice(10, 12)),
    Number(folder.slice(12, 14))
  );

const formatTimestamp = (milliseconds: number) =>
  new Date(milliseconds).toISOString().slice(0, 19).replaceAll(/[-:T]/gu, "");

const folderNameOf = (folder: string) => folder.slice(timestampLength);

const laterThan = (folder: string, previousFolder: string) => {
  const earliest = folderTimestampOf(previousFolder) + 1000;
  const timestamp = Math.max(folderTimestampOf(folder), earliest);
  return `${formatTimestamp(timestamp)}${folderNameOf(folder)}`;
};

const lastOf = <Item>(items: readonly Item[]) => items.at(-1) as Item;

const requireFork = (
  own: readonly MigrationFolder[],
  known: ReadonlyMap<string, Snapshot>
) => {
  const first = own[0] as MigrationFolder;
  const [forkId = ""] = first.snapshot.prevIds;
  const fork = known.get(forkId);
  if (fork === undefined) {
    throw new MigrationRebaseConflictError(
      `The snapshot ${forkId} that ${first.folder} follows is in neither the base nor the branch.`
    );
  }
  return fork;
};

const requireNoSharedTable = (
  folder: string,
  ownTables: ReadonlySet<string>,
  baseTables: ReadonlySet<string>
) => {
  const shared = [...ownTables].filter((table) => baseTables.has(table));
  if (shared.length > 0) {
    throw new MigrationRebaseConflictError(
      `${folder} changes the table ${shared.join(", ")}, which the base changed too. Its SQL was written for the old table. Delete this folder, restore migrations.js from the base, and generate it again.`
    );
  }
};

const requireCustomSqlAvoidsTables = (
  migration: MigrationFolder,
  baseTables: ReadonlySet<string>
) => {
  const mentioned = [...baseTables].filter((table) =>
    migration.sql?.includes(`\`${table}\``)
  );
  if (mentioned.length > 0) {
    throw new MigrationRebaseConflictError(
      `${migration.folder} is a custom migration that names the table ${mentioned.join(", ")}, which the base changed. Read its SQL against the new table. Then delete the folder, restore migrations.js from the base, and make the custom migration again.`
    );
  }
};

export const rebaseMigrations = (input: {
  readonly base: readonly MigrationFolder[];
  readonly own: readonly MigrationFolder[];
}): readonly RebasedMigration[] => {
  if (input.own.length === 0) {
    return [];
  }
  const known = new Map(
    [...input.base, ...input.own].map(({ snapshot }) => [snapshot.id, snapshot])
  );
  const fork = requireFork(input.own, known);
  const baseTip = lastOf(input.base);
  if (baseTip.snapshot.id === fork.id) {
    return input.own.map((migration) => ({
      previousFolder: migration.folder,
      ...migration,
    }));
  }
  const baseTables = tablesTouchedBy(
    deltaBetween(fork.ddl, baseTip.snapshot.ddl),
    fork.ddl
  );
  const rebased: RebasedMigration[] = [];
  let { ddl } = baseTip.snapshot;
  let previous = { id: baseTip.snapshot.id, folder: baseTip.folder };
  for (const migration of input.own) {
    const [parentId = ""] = migration.snapshot.prevIds;
    const parent = known.get(parentId) ?? fork;
    const delta = deltaBetween(parent.ddl, migration.snapshot.ddl);
    requireNoSharedTable(
      migration.folder,
      tablesTouchedBy(delta, parent.ddl),
      baseTables
    );
    if (delta.removedKeys.length === 0 && delta.upserted.length === 0) {
      requireCustomSqlAvoidsTables(migration, baseTables);
    }
    ddl = applyDelta(ddl, delta);
    const folder = laterThan(migration.folder, previous.folder);
    rebased.push({
      previousFolder: migration.folder,
      folder,
      snapshot: { ...migration.snapshot, prevIds: [previous.id], ddl },
    });
    previous = { id: migration.snapshot.id, folder };
  }
  return rebased;
};
