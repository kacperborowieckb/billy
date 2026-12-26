import type { FakeDatabase } from "./account-contents.ts";
import { accept, decline, pageOf, refusals } from "./answers.ts";
import { fakeUuid } from "./fake-ids.ts";
import { whenFound } from "./route.ts";
import type { ChangeCall, Route } from "./route.ts";

const shownDatabase = ({ id, name, sizeBytes }: FakeDatabase) => ({
  uuid: id,
  name,
  version: "production",
  jurisdiction: null,
  file_size: sizeBytes,
});

const withDatabase = whenFound(
  ({ account, reference }) =>
    account.contents.databases.find(({ id }) => id === reference),
  ({ reference }) =>
    decline({
      status: 404,
      code: 7404,
      message: `The database ${reference} could not be found`,
    })
);

const makeDatabase = ({ account, body, change }: ChangeCall) => {
  const { name } = body as { readonly name: string };
  const { contents } = account;
  if (contents.databases.some((database) => database.name === name)) {
    return decline(refusals.databaseExists);
  }
  const made = { id: fakeUuid(name), name, sizeBytes: 12_288 };
  change(name, { ...contents, databases: [...contents.databases, made] });
  return accept(shownDatabase(made));
};

const rowCount = (count: number) =>
  accept([{ success: true, results: [{ row_count: count }] }]);

const countRows = withDatabase(({ owners }, { body }) => {
  const { sql } = body as { readonly sql: string };
  if (sql.includes("sqlite_master")) {
    return rowCount(owners === undefined ? 0 : 1);
  }
  return owners === undefined
    ? decline(refusals.tableMissing)
    : rowCount(owners);
});

export const databaseRoutes: readonly Route[] = [
  {
    method: "POST",
    path: /^d1\/database$/u,
    changes: "d1-database",
    answer: makeDatabase,
  },
  {
    method: "POST",
    path: /^d1\/database\/(?<reference>[^/]+)\/query$/u,
    answer: countRows,
  },
  {
    method: "GET",
    path: /^d1\/database$/u,
    answer: ({ account, url }) => {
      const { shown, info } = pageOf(account.contents.databases, url, 100);
      return accept(shown.map(shownDatabase), info);
    },
  },
  {
    method: "GET",
    path: /^d1\/database\/(?<reference>[^/]+)$/u,
    answer: withDatabase((database) => accept(shownDatabase(database))),
  },
  {
    method: "DELETE",
    path: /^d1\/database\/(?<reference>[^/]+)$/u,
    changes: "d1-database",
    answer: withDatabase(
      ({ id, name }, { account: { contents }, change }: ChangeCall) => {
        change(name, {
          ...contents,
          databases: contents.databases.filter(
            (database) => database.id !== id
          ),
        });
        return accept(null);
      }
    ),
  },
];
