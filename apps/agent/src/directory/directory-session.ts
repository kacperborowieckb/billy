import { D1Client } from "@effect/sql-d1";
import { makeWithDefaults } from "drizzle-orm/effect-d1";
import { Effect } from "effect";

import { DirectoryUnavailable } from "./directory-unavailable.ts";

export const unavailable = (cause: unknown) =>
  new DirectoryUnavailable({ cause });

const sessionClient = (session: D1DatabaseSession) =>
  D1Client.layer({ db: session as unknown as D1Database });

export const openDatabase = (session: D1DatabaseSession) =>
  makeWithDefaults({}).pipe(
    Effect.provide(sessionClient(session)),
    Effect.mapError(unavailable)
  );

export const runBatch = Effect.fnUntraced(function* runBatch(
  database: Effect.Success<ReturnType<typeof openDatabase>>,
  queries: readonly { toSQL: () => { sql: string; params: unknown[] } }[]
) {
  const client = database.$client;
  const statements = queries.map((query) => {
    const { sql, params } = query.toSQL();
    return client.unsafe(sql, params);
  });
  return yield* client.batch(statements);
});
