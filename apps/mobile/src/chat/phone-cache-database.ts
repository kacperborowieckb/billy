import * as SQLite from "expo-sqlite";

const databaseName = "billy-phone-cache.db";

export const openPhoneCacheDatabase = () =>
  SQLite.openDatabaseAsync(databaseName);
