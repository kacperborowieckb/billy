import { Console, Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";

import { exitWithFailureWhen } from "../exit-code.ts";
import { keepRowCounter } from "./keep-row-counter.ts";
import { keepTriggers } from "./keep-triggers.ts";
import {
  formatMigrations,
  migrationFolderNamesIn,
  personalAgentMigrationsDirectory,
  readBaseMigrationFolders,
  readMigrationFolder,
  readMigrationSql,
  removeMigrationFolder,
  renameMigrationFolder,
  gitIsAncestorOfHead,
  runDrizzleKitGenerate,
  takeBaseBundleWhenConflicted,
  gitRebaseIsRunning,
  writeMigrationSql,
  writeMigrationsBundle,
  writeSnapshot,
} from "./migration-files.ts";
import {
  MigrationRebaseConflictError,
  rebaseMigrations,
} from "./rebase-migrations.ts";

const newFoldersAfter = (before: readonly string[]) =>
  migrationFolderNamesIn(personalAgentMigrationsDirectory).filter(
    (folder) => !before.includes(folder)
  );

const generate = (customName: string | undefined) => {
  const before = migrationFolderNamesIn(personalAgentMigrationsDirectory);
  if (customName === undefined) {
    runDrizzleKitGenerate("drizzle.directory.config.ts");
    runDrizzleKitGenerate("drizzle.personal-agent.config.ts");
  } else {
    runDrizzleKitGenerate("drizzle.personal-agent.config.ts", [
      "--custom",
      "--name",
      customName,
    ]);
  }
  for (const folder of newFoldersAfter(before)) {
    writeMigrationSql(
      folder,
      keepTriggers(
        keepRowCounter(readMigrationSql(folder)),
        before.map(readMigrationSql)
      )
    );
  }
  writeMigrationsBundle();
  formatMigrations();
};

const requireSnapshotsMatchSchema = () => {
  const before = migrationFolderNamesIn(personalAgentMigrationsDirectory);
  runDrizzleKitGenerate("drizzle.personal-agent.config.ts");
  const invented = newFoldersAfter(before);
  for (const folder of invented) {
    removeMigrationFolder(folder);
  }
  if (invented.length > 0) {
    throw new MigrationRebaseConflictError(
      `The rebuilt snapshots do not match the table schema: Drizzle Kit wants a new migration (${invented.join(", ")}). Change the schema files or generate the migration again by hand.`
    );
  }
};

const rebase = (base: string) => {
  if (!gitIsAncestorOfHead(base)) {
    throw new MigrationRebaseConflictError(
      `${base} is not part of this branch. Run git rebase ${base} first, or pass the ref that you rebased onto with --onto.`
    );
  }
  const baseFolders = readBaseMigrationFolders(base);
  const baseNames = new Set(baseFolders.map(({ folder }) => folder));
  const own = migrationFolderNamesIn(personalAgentMigrationsDirectory)
    .filter((folder) => !baseNames.has(folder))
    .map((folder) =>
      readMigrationFolder(personalAgentMigrationsDirectory, folder)
    );
  const rebased = rebaseMigrations({ base: baseFolders, own });
  const originals = own.map((migration) => ({
    folder: migration.folder,
    snapshot: migration.snapshot,
  }));
  const renamed = rebased.filter(
    ({ folder, previousFolder }) => folder !== previousFolder
  );
  for (const migration of rebased) {
    writeSnapshot(migration.previousFolder, migration.snapshot);
  }
  for (const migration of renamed) {
    renameMigrationFolder(migration.previousFolder, migration.folder);
  }
  try {
    requireSnapshotsMatchSchema();
  } catch (error) {
    for (const migration of renamed) {
      renameMigrationFolder(migration.folder, migration.previousFolder);
    }
    for (const original of originals) {
      writeSnapshot(original.folder, original.snapshot);
    }
    writeMigrationsBundle();
    formatMigrations();
    throw error;
  }
  writeMigrationsBundle();
  formatMigrations();
  return rebased;
};

const renderRebased = (rebased: ReturnType<typeof rebase>) =>
  rebased.length === 0
    ? "This branch has no Personal Agent migration of its own."
    : rebased
        .map(
          ({ previousFolder, folder }) =>
            `${previousFolder === folder ? "kept   " : "renamed"} ${folder}`
        )
        .join("\n");

const generateCommand = Command.make(
  "generate",
  {
    custom: Flag.String("custom").pipe(
      Flag.withDescription(
        "Make an empty custom Personal Agent migration with this name, for SQL that Drizzle Kit cannot write. Then format the generated files."
      ),
      Flag.optional
    ),
  },
  ({ custom }) => Effect.sync(() => generate(Option.getOrUndefined(custom)))
).pipe(
  Command.withDescription(
    "Run Drizzle Kit for the Directory and the Personal Agent. Keep the row counter (sqlite_sequence) of a rebuilt table with AUTOINCREMENT. Drop each Personal Agent trigger that names a rebuilt table before the rebuild, and create it again after it. Format the generated files."
  )
);

const rebaseCommand = Command.make(
  "rebase",
  {
    onto: Flag.String("onto").pipe(
      Flag.withDescription(
        "The git ref that holds the migrations to build on, for example origin/main"
      ),
      Flag.withDefault("origin/main")
    ),
  },
  ({ onto }) =>
    Effect.gen(function* rebaseMigrationsCommand() {
      if (gitRebaseIsRunning()) {
        const resolved = takeBaseBundleWhenConflicted();
        yield* Console.log(
          resolved
            ? "Took migrations.js of the base and staged it. Run git rebase --continue. When the git rebase has ended, run this command again."
            : "A git rebase is running. Run this command again when it has ended."
        );
        return;
      }
      const outcome = yield* Effect.try({
        try: () => rebase(onto),
        catch: (error) => error,
      }).pipe(Effect.result);
      if (outcome._tag === "Failure") {
        const { failure } = outcome;
        yield* Console.error(
          failure instanceof MigrationRebaseConflictError
            ? failure.message
            : String(failure)
        );
        yield* exitWithFailureWhen(true);
        return;
      }
      yield* Console.log(renderRebased(outcome.success));
    })
).pipe(
  Command.withDescription(
    "Run it when a git rebase stops on migrations.js. It takes the file of the base. Run it again after the git rebase has ended. It renames the migration folders of this branch so that they sort after the base. It chains and merges their snapshots, keeps the SQL of each migration, and writes migrations.js. It fails when the branch and the base changed the same table."
  )
);

export const migrations = Command.make("migrations").pipe(
  Command.withDescription(
    "Generate Drizzle migrations and rebase a branch's Personal Agent migrations."
  ),
  Command.withSubcommands([generateCommand, rebaseCommand])
);
