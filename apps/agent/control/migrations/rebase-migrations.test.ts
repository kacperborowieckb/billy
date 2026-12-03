import { describe, expect, it } from "vitest";

import {
  MigrationRebaseConflictError,
  rebaseMigrations,
} from "./rebase-migrations.ts";
import type { MigrationFolder } from "./rebase-migrations.ts";
import type { SnapshotEntity } from "./snapshot-delta.ts";

const table = (name: string): SnapshotEntity => ({
  entityType: "tables",
  name,
});

const column = (tableName: string, name: string): SnapshotEntity => ({
  entityType: "columns",
  table: tableName,
  name,
});

const folderOf = (
  folder: string,
  ids: { readonly id: string; readonly prevId: string },
  ddl: readonly SnapshotEntity[]
): MigrationFolder => ({
  folder,
  snapshot: {
    version: "7",
    dialect: "sqlite",
    id: ids.id,
    prevIds: [ids.prevId],
    ddl,
    renames: [],
  },
});

const forkDdl = [table("notes"), column("notes", "id")];
const fork = folderOf(
  "20261201000000_fork",
  { id: "fork", prevId: "root" },
  forkDdl
);

const baseTip = folderOf(
  "20261202000000_base_adds_tags",
  { id: "base", prevId: "fork" },
  [...forkDdl, table("tags"), column("tags", "id")]
);

const ownSchema = folderOf(
  "20261201100000_own_adds_labels",
  { id: "own-1", prevId: "fork" },
  [...forkDdl, table("labels"), column("labels", "id")]
);

const ownCustom = folderOf(
  "20261201100001_own_backfill",
  { id: "own-2", prevId: "own-1" },
  ownSchema.snapshot.ddl
);

const ownSecondSchema = folderOf(
  "20261201100002_own_label_name",
  { id: "own-3", prevId: "own-2" },
  [...ownSchema.snapshot.ddl, column("labels", "name")]
);

describe("rebaseMigrations", () => {
  it("keeps a branch whose base did not change", () => {
    const rebased = rebaseMigrations({ base: [fork], own: [ownSchema] });
    expect(rebased.map(({ folder }) => folder)).toEqual([ownSchema.folder]);
    expect(rebased[0]?.snapshot).toEqual(ownSchema.snapshot);
  });

  it("sorts the migrations of the branch after the base and keeps their order", () => {
    const rebased = rebaseMigrations({
      base: [fork, baseTip],
      own: [ownSchema, ownCustom, ownSecondSchema],
    });
    expect(rebased.map(({ folder }) => folder)).toEqual([
      "20261202000001_own_adds_labels",
      "20261202000002_own_backfill",
      "20261202000003_own_label_name",
    ]);
  });

  it("chains the snapshots from the tip of the base and carries the changes of both sides", () => {
    const rebased = rebaseMigrations({
      base: [fork, baseTip],
      own: [ownSchema, ownCustom, ownSecondSchema],
    });
    expect(rebased.map(({ snapshot }) => snapshot.prevIds)).toEqual([
      ["base"],
      ["own-1"],
      ["own-2"],
    ]);
    const names = rebased[2]?.snapshot.ddl.map(({ name }) => name);
    expect(names).toEqual(
      expect.arrayContaining(["notes", "tags", "labels", "name"])
    );
    expect(rebased[1]?.snapshot.ddl).toEqual(rebased[0]?.snapshot.ddl);
  });

  it("keeps a folder name that already sorts after the base", () => {
    const later = folderOf(
      "20261203000000_own_late",
      { id: "own-1", prevId: "fork" },
      [...forkDdl, table("labels")]
    );
    const rebased = rebaseMigrations({ base: [fork, baseTip], own: [later] });
    expect(rebased[0]?.folder).toBe(later.folder);
  });

  it("is a no-op when run again on its own result", () => {
    const first = rebaseMigrations({
      base: [fork, baseTip],
      own: [ownSchema, ownCustom],
    });
    const second = rebaseMigrations({
      base: [fork, baseTip],
      own: first.map(({ folder, snapshot }) => ({ folder, snapshot })),
    });
    expect(second.map(({ folder }) => folder)).toEqual(
      first.map(({ folder }) => folder)
    );
    expect(second.map(({ snapshot }) => snapshot)).toEqual(
      first.map(({ snapshot }) => snapshot)
    );
  });

  it("refuses a branch that changed a table that the base changed", () => {
    const baseChangesNotes = folderOf(
      "20261202000000_base_notes_title",
      { id: "base", prevId: "fork" },
      [...forkDdl, column("notes", "title")]
    );
    const ownChangesNotes = folderOf(
      "20261201100000_own_notes_body",
      { id: "own-1", prevId: "fork" },
      [...forkDdl, column("notes", "body")]
    );
    expect(() =>
      rebaseMigrations({
        base: [fork, baseChangesNotes],
        own: [ownChangesNotes],
      })
    ).toThrow(MigrationRebaseConflictError);
  });

  it("returns nothing for a branch with no migration", () => {
    expect(rebaseMigrations({ base: [fork, baseTip], own: [] })).toEqual([]);
  });

  it("refuses a custom migration that names a table that the base changed", () => {
    const baseChangesNotes = folderOf(
      "20261202000000_base_notes_title",
      { id: "base", prevId: "fork" },
      [...forkDdl, column("notes", "title")]
    );
    const custom = {
      ...folderOf(
        "20261201100000_own_backfill",
        { id: "own-1", prevId: "fork" },
        forkDdl
      ),
      sql: "UPDATE `notes` SET `id` = `id`;",
    };
    expect(() =>
      rebaseMigrations({ base: [fork, baseChangesNotes], own: [custom] })
    ).toThrow(MigrationRebaseConflictError);
  });

  it("keeps a custom migration that names only tables that the base left alone", () => {
    const custom = {
      ...folderOf(
        "20261201100000_own_backfill",
        { id: "own-1", prevId: "fork" },
        forkDdl
      ),
      sql: "UPDATE `notes` SET `id` = `id`;",
    };
    expect(
      rebaseMigrations({ base: [fork, baseTip], own: [custom] })
    ).toHaveLength(1);
  });
});
