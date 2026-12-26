import type { FakeDatabase } from "./account-contents.ts";
import { accept, decline, pageOf } from "./answers.ts";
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

export const databaseRoutes: readonly Route[] = [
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
