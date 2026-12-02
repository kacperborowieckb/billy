import { execFileSync } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import nodePath from "node:path";

import { agentRoot } from "../workspace.ts";
import { renderMigrationsBundle } from "./migrations-bundle.ts";
import type { MigrationFolder } from "./rebase-migrations.ts";
import type { Snapshot } from "./snapshot-delta.ts";

export const personalAgentMigrationsDirectory = nodePath.join(
  agentRoot,
  "src/personal-agent/migrations"
);

export const directoryMigrationsDirectory = nodePath.join(
  agentRoot,
  "src/directory/migrations"
);

const bundlePath = nodePath.join(
  personalAgentMigrationsDirectory,
  "migrations.js"
);

const folderPattern = /^\d{14}_/u;

const run = (program: string, args: readonly string[], inherit = false) =>
  execFileSync(program, args, {
    cwd: agentRoot,
    encoding: "utf-8",
    stdio: inherit ? "inherit" : ["ignore", "pipe", "pipe"],
  });

const git = (args: readonly string[]) => run("git", args).trim();

export const migrationFolderNamesIn = (directory: string) =>
  readdirSync(directory)
    .filter((name) => folderPattern.test(name))
    .toSorted();

export const readMigrationFolder = (
  directory: string,
  folder: string
): MigrationFolder => ({
  folder,
  snapshot: JSON.parse(
    readFileSync(nodePath.join(directory, folder, "snapshot.json"), "utf-8")
  ) as Snapshot,
  sql: readFileSync(nodePath.join(directory, folder, "migration.sql"), "utf-8"),
});

const personalAgentPathInRepository = () =>
  nodePath.posix.join(
    git(["rev-parse", "--show-prefix"]),
    "src/personal-agent/migrations"
  );

export const readBaseMigrationFolders = (
  ref: string
): readonly MigrationFolder[] => {
  const path = personalAgentPathInRepository();
  const folders = git([
    "ls-tree",
    "--full-tree",
    "--name-only",
    `${ref}:${path}`,
  ])
    .split("\n")
    .filter((name) => folderPattern.test(name))
    .toSorted();
  return folders.map((folder) => ({
    folder,
    snapshot: JSON.parse(
      git(["show", `${ref}:${path}/${folder}/snapshot.json`])
    ) as Snapshot,
  }));
};

export const writeSnapshot = (folder: string, snapshot: Snapshot) =>
  writeFileSync(
    nodePath.join(personalAgentMigrationsDirectory, folder, "snapshot.json"),
    `${JSON.stringify(snapshot, null, 2)}\n`
  );

export const renameMigrationFolder = (from: string, to: string) =>
  renameSync(
    nodePath.join(personalAgentMigrationsDirectory, from),
    nodePath.join(personalAgentMigrationsDirectory, to)
  );

export const removeMigrationFolder = (folder: string) =>
  rmSync(nodePath.join(personalAgentMigrationsDirectory, folder), {
    recursive: true,
  });

export const readMigrationSql = (folder: string) =>
  readFileSync(
    nodePath.join(personalAgentMigrationsDirectory, folder, "migration.sql"),
    "utf-8"
  );

export const writeMigrationSql = (folder: string, sql: string) =>
  writeFileSync(
    nodePath.join(personalAgentMigrationsDirectory, folder, "migration.sql"),
    sql
  );

export const writeMigrationsBundle = () =>
  writeFileSync(
    bundlePath,
    renderMigrationsBundle(
      migrationFolderNamesIn(personalAgentMigrationsDirectory)
    )
  );

export const formatMigrations = () =>
  run(
    "pnpm",
    [
      "exec",
      "oxfmt",
      personalAgentMigrationsDirectory,
      directoryMigrationsDirectory,
    ],
    true
  );

export const runDrizzleKitGenerate = (
  config: string,
  extraArguments: readonly string[] = []
) =>
  run(
    "pnpm",
    ["exec", "drizzle-kit", "generate", "--config", config, ...extraArguments],
    true
  );

export const gitIsAncestorOfHead = (ref: string) => {
  try {
    git(["merge-base", "--is-ancestor", ref, "HEAD"]);
    return true;
  } catch {
    return false;
  }
};

export const gitRebaseIsRunning = () =>
  ["rebase-merge", "rebase-apply"].some((name) =>
    existsSync(
      nodePath.resolve(agentRoot, git(["rev-parse", "--git-path", name]))
    )
  );

export const takeBaseBundleWhenConflicted = () => {
  if (git(["ls-files", "--unmerged", "--", bundlePath]) === "") {
    return false;
  }
  git(["checkout", "--ours", "--", bundlePath]);
  git(["add", "--", bundlePath]);
  return true;
};
