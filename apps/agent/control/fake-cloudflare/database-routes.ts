import type { FakeDatabase } from "./account-contents.ts";
import { accept, decline, pageOf } from "./answers.ts";
import type { Route, RouteCall } from "./route.ts";

const shownDatabase = ({ id, name, sizeBytes }: FakeDatabase) => ({
  uuid: id,
  name,
  version: "production",
  jurisdiction: null,
  file_size: sizeBytes,
});

const withDatabase =
  (answer: (database: FakeDatabase, call: RouteCall) => Response) =>
  (call: RouteCall) => {
    const database = call.account.contents.databases.find(
      ({ id }) => id === call.name
    );
    return database === undefined
      ? decline({
          status: 404,
          code: 7404,
          message: `The database ${call.name} could not be found`,
        })
      : answer(database, call);
  };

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
    path: /^d1\/database\/(?<name>[^/]+)$/u,
    answer: withDatabase((database) => accept(shownDatabase(database))),
  },
  {
    method: "DELETE",
    path: /^d1\/database\/(?<name>[^/]+)$/u,
    changes: "d1-database",
    answer: withDatabase(({ id, name }, { account: { contents }, change }) => {
      change(name, {
        ...contents,
        databases: contents.databases.filter((database) => database.id !== id),
      });
      return accept(null);
    }),
  },
];
