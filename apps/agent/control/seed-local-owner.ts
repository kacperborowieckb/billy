import { readdirSync } from "node:fs";
import nodePath from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Data, Effect } from "effect";

import { insertOf } from "./seed-rows.ts";
import type { SeedRow } from "./seed-rows.ts";
import { agentRoot } from "./workspace.ts";

const durableObjectState = nodePath.join(
  agentRoot,
  ".wrangler/state/v3/do/assistant-agent-PersonalAgent"
);

export class LocalOwnerNotFound extends Data.TaggedError("LocalOwnerNotFound")<{
  readonly count: number;
}> {
  override get message() {
    return `The local state must hold the data of exactly one Owner, and it holds ${this.count}. Use a disposable worktree, add one Owner, and read the goals report once.`;
  }
}

const isPersonalAgentFile = (file: string) => {
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    return (
      database
        .prepare("SELECT 1 FROM sqlite_master WHERE name = 'inbox_events'")
        .get() !== undefined
    );
  } finally {
    database.close();
  }
};

const insertAll = (file: string, rows: readonly SeedRow[]) => {
  const database = new DatabaseSync(file);
  try {
    database.exec("BEGIN");
    for (const row of rows) {
      const { statement, bindings } = insertOf(row);
      database.prepare(statement).run(...bindings);
    }
    database.exec("COMMIT");
  } finally {
    database.close();
  }
};

export const seedLocalOwner = Effect.fnUntraced(function* seedLocalOwner(
  rows: readonly SeedRow[]
) {
  const files = yield* Effect.sync(() =>
    readdirSync(durableObjectState)
      .filter((name) => name.endsWith(".sqlite"))
      .map((name) => nodePath.join(durableObjectState, name))
      .filter(isPersonalAgentFile)
  );
  const [file] = files;
  if (file === undefined || files.length > 1) {
    return yield* new LocalOwnerNotFound({ count: files.length });
  }
  yield* Effect.sync(() => insertAll(file, rows));
});
