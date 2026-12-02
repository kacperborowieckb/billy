import { Console, Effect } from "effect";
import { Command, Flag } from "effect/cli";

import { exitWithFailureWhen } from "../exit-code.ts";
import { keepRowCounter } from "./keep-row-counter.ts";
import {
  directoryMigrationsDirectory,
  formatMigrations,
  migrationFolderNamesIn,
  personalAgentMigrationsDirectory,
  readBaseMigrationFolders,
  readMigrationFolder,
  readMigrationSql,
  removeMigrationFolder,
  renameMigrationFolder,
  runDrizzleKitGenerate,
  takeBaseBundleWhenConflicted,
  gitRebaseIsRunning,
  writeMigrationSql,
  writeMigrationsBundle,
  writeSnapshot,
} from "./migration-files.ts";
import {
  MigrationRebaseConflict,
  rebaseMigrations,
} from "./rebase-migrations.ts";

const newFoldersAfter = (before: readonly string[]) =>
  migrationFolderNamesIn(personalAgentMigrationsDirectory).filter(
    (folder) => !before.includes(folder)
  );

const generate = () => {
  const before = migrationFolderNamesIn(personalAgentMigrationsDirectory);
  runDrizzleKitGenerate("drizzle.directory.config.ts");
  runDrizzleKitGenerate("drizzle.personal-agent.config.ts");
  for (const folder of newFoldersAfter(before)) {
    writeMigrationSql(folder, keepRowCounter(readMigrationSql(folder)));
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
    throw new MigrationRebaseConflict(
      `The rebuilt snapshots do not match the table schema: Drizzle Kit wants a new migration (${invented.join(", ")}). Change the schema files or generate the migration again by hand.`
    );
  }
};

const rebase = (base: string) => {
  const baseFolders = readBaseMigrationFolders(base);
  const baseNames = new Set(baseFolders.map(({ folder }) => folder));
  const own = migrationFolderNamesIn(personalAgentMigrationsDirectory)
    .filter((folder) => !baseNames.has(folder))
    .map((folder) =>
      readMigrationFolder(personalAgentMigrationsDirectory, folder)
    );
  const rebased = rebaseMigrations({ base: baseFolders, own });
  for (const migration of rebased) {
    writeSnapshot(migration.previousFolder, migration.snapshot);
  }
  for (const migration of rebased.filter(
    ({ folder, previousFolder }) => folder !== previousFolder
  )) {
    renameMigrationFolder(migration.previousFolder, migration.folder);
  }
  requireSnapshotsMatchSchema();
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

const generateCommand = Command.make("generate", {}, () =>
  Effect.sync(generate)
).pipe(
  Command.withDescription(
    "Run Drizzle Kit for the Directory and the Personal Agent, keep the row counter (sqlite_sequence) of a rebuilt table with AUTOINCREMENT, and format the generated files."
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
        const failure = outcome.failure;
        yield* Console.error(
          failure instanceof MigrationRebaseConflict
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
    "Run it when a git rebase stops on migrations.js (it takes the file of the base), and again after the git rebase has ended: put the Personal Agent migrations of this branch after the ones of the base: rename the folders so that they sort last, chain and merge their snapshots, keep the SQL of each migration (custom data migrations too), and write migrations.js. Fails when the branch and the base changed the same table."
  )
);

export const migrations = Command.make("migrations").pipe(
  Command.withDescription(
    "Generate Drizzle migrations and rebase a branch's Personal Agent migrations."
  ),
  Command.withSubcommands([generateCommand, rebaseCommand])
);
