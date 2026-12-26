import { Effect, Option, Schema } from "effect";

import { missingAsNone } from "../cloudflare/cloudflare-api.ts";
import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import type { InstanceNames } from "../instance/instance-names.ts";

const DatabaseSchema = Schema.Struct({
  uuid: Schema.String,
  name: Schema.String,
});

export const findDatabase = (api: AccountApi, { database }: InstanceNames) =>
  api
    .readPages("d1/database", DatabaseSchema)
    .pipe(
      Effect.map((databases) =>
        Option.fromUndefinedOr(databases.find(({ name }) => name === database))
      )
    );

export const makeDatabaseWhenMissing = Effect.fnUntraced(
  function* makeDatabaseWhenMissing(api: AccountApi, names: InstanceNames) {
    const existing = yield* findDatabase(api, names);
    const { uuid } = Option.isSome(existing)
      ? existing.value
      : yield* api.call(
          {
            method: "POST",
            path: "d1/database",
            body: { name: names.database },
          },
          DatabaseSchema
        );
    return uuid;
  }
);

export const makeBucketWhenMissing = Effect.fnUntraced(
  function* makeBucketWhenMissing(api: AccountApi, { bucket }: InstanceNames) {
    const existing = yield* api
      .read(`r2/buckets/${bucket}`, Schema.Unknown)
      .pipe(missingAsNone);
    if (Option.isNone(existing)) {
      yield* api.change({
        method: "POST",
        path: "r2/buckets",
        body: { name: bucket },
      });
    }
  }
);

const RowCountSchema = Schema.NonEmptyArray(
  Schema.Struct({
    results: Schema.NonEmptyArray(Schema.Struct({ row_count: Schema.Number })),
  })
);

const countRows = (api: AccountApi, databaseId: string, from: string) =>
  api
    .call(
      {
        method: "POST",
        path: `d1/database/${databaseId}/query`,
        body: { sql: `SELECT count(*) AS row_count FROM ${from}` },
      },
      RowCountSchema
    )
    .pipe(Effect.map(([{ results }]) => results[0].row_count));

const ownersTable = "sqlite_master WHERE type = 'table' AND name = 'owners'";

export const directoryHasOwners = Effect.fnUntraced(
  function* directoryHasOwners(api: AccountApi, databaseId: string) {
    const isMigrated = (yield* countRows(api, databaseId, ownersTable)) > 0;
    return isMigrated && (yield* countRows(api, databaseId, "owners")) > 0;
  }
);
