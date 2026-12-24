import { DatabaseSync } from "node:sqlite";

import { openPhoneCache } from "../src/chat/phone-cache.ts";

const nodeDatabase = (database) => {
  const adapter = {
    execAsync: (source) => {
      database.exec(source);
      return Promise.resolve();
    },
    runAsync: (source, ...params) => {
      const { changes } = database.prepare(source).run(...params);
      return Promise.resolve({ changes: Number(changes) });
    },
    getAllAsync: (source, ...params) =>
      Promise.resolve(database.prepare(source).all(...params)),
    withExclusiveTransactionAsync: async (task) => {
      database.exec("BEGIN");
      try {
        await task(adapter);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return adapter;
};

export const phoneDatabase = () => {
  const database = nodeDatabase(new DatabaseSync(":memory:"));
  return () => Promise.resolve(database);
};

export const phoneOf =
  (openDatabase, now) =>
  (deviceId, at = now) =>
    openPhoneCache(openDatabase, deviceId, () => at);
