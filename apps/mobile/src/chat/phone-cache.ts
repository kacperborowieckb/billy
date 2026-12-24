import type { DeviceId } from "@repo/contracts/pairing";
import { RoutineProgressSchema } from "@repo/contracts/routine-progress";
import type { RoutineProgress } from "@repo/contracts/routine-progress";
import {
  ClientMessageIdSchema,
  TranscriptItemSchema,
} from "@repo/contracts/transcript";
import type {
  TranscriptCursor,
  TranscriptItem,
  TranscriptRevision,
} from "@repo/contracts/transcript";
import { Option, Schema } from "effect";

import {
  createPageTables,
  deletePageRows,
  memoryOnlyPageCache,
  pageCacheOf,
} from "../pages/page-cache.ts";
import type { PageCache, PageCacheAccess } from "../pages/page-cache.ts";
import type { CacheDatabase } from "./cache-database";
import { cursorOfFact, revisionOfFact } from "./cache-facts.ts";
import { ignoreFailure, taskQueue } from "./cache-queue.ts";
import type { CachedTranscript } from "./cached-transcript";
import type { PendingMessage } from "./pending-messages";

export const cacheWindowMillis = 90 * 24 * 60 * 60 * 1000;

const createTables = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS transcript_items (
  cursor INTEGER PRIMARY KEY NOT NULL,
  recorded_at_millis INTEGER NOT NULL,
  item TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS outbox (
  client_message_id TEXT PRIMARY KEY NOT NULL,
  position INTEGER NOT NULL,
  text TEXT NOT NULL,
  stored INTEGER NOT NULL,
  reply_target TEXT
);
CREATE TABLE IF NOT EXISTS outbox_files (
  client_message_id TEXT PRIMARY KEY NOT NULL,
  file TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS routine_progress (
  position INTEGER PRIMARY KEY NOT NULL,
  routine TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cache_facts (
  name TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);
${createPageTables}`;

type FactName =
  | "deviceId"
  | "startCursor"
  | "readCursor"
  | "earlierMessagesInTelegram"
  | "transcriptRevision";

interface ItemRow {
  readonly item: string;
}

interface RoutineRow {
  readonly routine: string;
}

interface OutboxRow {
  readonly client_message_id: string;
  readonly text: string;
  readonly stored: number;
  readonly reply_target: string | null;
  readonly file: string | null;
}

interface FactRow {
  readonly name: FactName;
  readonly value: string;
}

const ItemJsonSchema = Schema.fromJsonString(TranscriptItemSchema);

const itemOfRow = ({ item }: ItemRow) =>
  Schema.decodeUnknownOption(ItemJsonSchema)(item);

const RoutineJsonSchema = Schema.fromJsonString(RoutineProgressSchema);

const routineOfRow = ({ routine }: RoutineRow) =>
  Schema.decodeUnknownOption(RoutineJsonSchema)(routine);

const ReplyTargetJsonSchema = Schema.fromJsonString(
  Schema.Struct({
    channelMessageId: Schema.String,
    quote: Schema.Struct({
      sender: Schema.Literals(["billy", "you"]),
      text: Schema.String,
    }),
  })
);

const replyTargetOfRow = ({ reply_target }: OutboxRow) =>
  reply_target === null
    ? {}
    : Option.match(
        Schema.decodeUnknownOption(ReplyTargetJsonSchema)(reply_target),
        {
          onNone: () => ({}),
          onSome: (replyTarget) => ({ replyTarget }),
        }
      );

const replyTargetText = ({ replyTarget }: PendingMessage) =>
  replyTarget === undefined
    ? null
    : Schema.encodeSync(ReplyTargetJsonSchema)(replyTarget);

const PendingFileJsonSchema = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    mediaType: Schema.String,
    byteSize: Schema.Number,
    recordedByOwner: Schema.Boolean,
    durationSeconds: Schema.optionalKey(Schema.Number),
    width: Schema.optionalKey(Schema.Number),
    height: Schema.optionalKey(Schema.Number),
    storedName: Schema.optionalKey(Schema.String),
  })
);

const fileOfRow = ({ file }: OutboxRow) =>
  file === null
    ? {}
    : Option.match(Schema.decodeUnknownOption(PendingFileJsonSchema)(file), {
        onNone: () => ({}),
        onSome: (decoded) => ({ file: decoded }),
      });

const pendingOfRow = (row: OutboxRow): Option.Option<PendingMessage> =>
  Option.map(
    Schema.decodeUnknownOption(ClientMessageIdSchema)(row.client_message_id),
    (clientMessageId): PendingMessage => ({
      clientMessageId,
      text: row.text,
      stored: row.stored === 1,
      ...replyTargetOfRow(row),
      ...fileOfRow(row),
    })
  ).pipe(Option.filter(({ text, file }) => text !== "" || file !== undefined));

export interface OpenedCache {
  readonly transcript: CachedTranscript;
  readonly readCursor: TranscriptCursor | undefined;
  readonly progress: readonly RoutineProgress[];
}

export interface PhoneCache {
  readonly opened: OpenedCache;
  readonly keepItems: (items: readonly TranscriptItem[]) => void;
  readonly keepOutbox: (pending: readonly PendingMessage[]) => void;
  readonly keepTranscriptStart: (cursor: TranscriptCursor) => void;
  readonly keepEarlierMessagesInTelegram: (shown: boolean) => void;
  readonly replaceTranscript: (revision: TranscriptRevision) => void;
  readonly keepReadCursor: (cursor: TranscriptCursor) => void;
  readonly keepProgress: (routines: readonly RoutineProgress[]) => void;
  readonly pages: PageCache;
}

const emptyOpenedCache: OpenedCache = {
  transcript: {
    items: [],
    pending: [],
    reachedStart: false,
    earlierMessagesInTelegram: true,
  },
  readCursor: undefined,
  progress: [],
};

const writeFact = (database: CacheDatabase, name: FactName, value: string) =>
  database.runAsync(
    "INSERT INTO cache_facts (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
    name,
    value
  );

const deleteEveryRow = `DELETE FROM transcript_items; DELETE FROM outbox; DELETE FROM outbox_files; DELETE FROM routine_progress; DELETE FROM cache_facts; ${deletePageRows}`;

const clearedForDevice = async (
  database: CacheDatabase,
  deviceId: DeviceId
) => {
  await database.withExclusiveTransactionAsync(async (transaction) => {
    await transaction.execAsync(deleteEveryRow);
    await writeFact(transaction, "deviceId", deviceId);
  });
};

const factsOf = async (database: CacheDatabase) => {
  const rows = await database.getAllAsync<FactRow>(
    "SELECT name, value FROM cache_facts"
  );
  return new Map(rows.map(({ name, value }) => [name, value]));
};

const belongsTo = async (database: CacheDatabase, deviceId: DeviceId) => {
  const facts = await factsOf(database);
  return facts.get("deviceId") === deviceId;
};

const dropItemsOutsideWindow = async (database: CacheDatabase, now: Date) => {
  await database.runAsync(
    "DELETE FROM transcript_items WHERE recorded_at_millis < ?",
    now.getTime() - cacheWindowMillis
  );
};

const readOpenedCache = async (
  database: CacheDatabase
): Promise<OpenedCache> => {
  const facts = await factsOf(database);
  const itemRows = await database.getAllAsync<ItemRow>(
    "SELECT item FROM transcript_items ORDER BY cursor"
  );
  const outboxRows = await database.getAllAsync<OutboxRow>(
    "SELECT client_message_id, text, stored, reply_target, file FROM outbox LEFT JOIN outbox_files USING (client_message_id) ORDER BY position"
  );
  const routineRows = await database.getAllAsync<RoutineRow>(
    "SELECT routine FROM routine_progress ORDER BY position"
  );
  const items = itemRows.flatMap((row) => Option.toArray(itemOfRow(row)));
  const [oldest] = items;
  return {
    transcript: {
      items,
      pending: outboxRows.flatMap((row) => Option.toArray(pendingOfRow(row))),
      reachedStart:
        oldest !== undefined &&
        oldest.cursor === cursorOfFact(facts.get("startCursor")),
      earlierMessagesInTelegram:
        facts.get("earlierMessagesInTelegram") !== "false",
      ...revisionOfFact(facts.get("transcriptRevision")),
    },
    readCursor: cursorOfFact(facts.get("readCursor")),
    progress: routineRows.flatMap((row) => Option.toArray(routineOfRow(row))),
  };
};

const preparedDatabase = async (
  database: CacheDatabase,
  deviceId: DeviceId,
  clock: () => Date
) => {
  await database.execAsync(createTables);
  const facts = await factsOf(database);
  if (facts.get("deviceId") !== deviceId) {
    await clearedForDevice(database, deviceId);
  }
  await dropItemsOutsideWindow(database, clock());
  return database;
};

interface OpenedDatabase {
  readonly database: CacheDatabase;
  readonly deviceId: DeviceId;
  readonly clock: () => Date;
}

const cacheOf = (
  { database, deviceId, clock }: OpenedDatabase,
  opened: OpenedCache
): PhoneCache => {
  const queue = taskQueue();
  const write = (task: (transaction: CacheDatabase) => Promise<unknown>) => {
    queue(() =>
      database.withExclusiveTransactionAsync(async (transaction) => {
        if (await belongsTo(transaction, deviceId)) {
          await task(transaction);
        }
      })
    ).catch(ignoreFailure);
  };
  const read = <Value>(task: (opened: CacheDatabase) => Promise<Value>) =>
    queue(async () =>
      (await belongsTo(database, deviceId)) ? await task(database) : null
    ).catch(ignoreFailure);
  const writeAtRevision: PageCacheAccess["writeAtRevision"] = (
    revision,
    task
  ) =>
    write(async (transaction) => {
      const facts = await factsOf(transaction);
      if (facts.get("transcriptRevision") === revision) {
        await task(transaction);
      }
    });
  return {
    opened,
    pages: pageCacheOf({ read, write, writeAtRevision }),
    keepItems: (items) =>
      write(async (transaction) => {
        await Promise.all(
          items.map((item) =>
            transaction.runAsync(
              "INSERT INTO transcript_items (cursor, recorded_at_millis, item) VALUES (?, ?, ?) ON CONFLICT (cursor) DO UPDATE SET recorded_at_millis = excluded.recorded_at_millis, item = excluded.item",
              item.cursor,
              Date.parse(item.recordedAt),
              Schema.encodeSync(ItemJsonSchema)(item)
            )
          )
        );
        await dropItemsOutsideWindow(transaction, clock());
      }),
    keepOutbox: (pending) =>
      write(async (transaction) => {
        await transaction.execAsync(
          "DELETE FROM outbox; DELETE FROM outbox_files;"
        );
        await Promise.all(
          pending.map((text, position) =>
            transaction.runAsync(
              "INSERT INTO outbox (client_message_id, position, text, stored, reply_target) VALUES (?, ?, ?, ?, ?)",
              text.clientMessageId,
              position,
              text.text,
              text.stored ? 1 : 0,
              replyTargetText(text)
            )
          )
        );
        await Promise.all(
          pending.flatMap(({ clientMessageId, file }) =>
            file === undefined
              ? []
              : [
                  transaction.runAsync(
                    "INSERT INTO outbox_files (client_message_id, file) VALUES (?, ?)",
                    clientMessageId,
                    Schema.encodeSync(PendingFileJsonSchema)(file)
                  ),
                ]
          )
        );
      }),
    keepTranscriptStart: (cursor) =>
      write((transaction) =>
        writeFact(transaction, "startCursor", String(cursor))
      ),
    keepEarlierMessagesInTelegram: (shown) =>
      write((transaction) =>
        writeFact(transaction, "earlierMessagesInTelegram", String(shown))
      ),
    replaceTranscript: (revision) =>
      write(async (transaction) => {
        await transaction.execAsync(
          `DELETE FROM transcript_items; DELETE FROM cache_facts WHERE name = 'startCursor'; ${deletePageRows}`
        );
        await writeFact(transaction, "transcriptRevision", revision);
      }),
    keepReadCursor: (cursor) =>
      write((transaction) =>
        writeFact(transaction, "readCursor", String(cursor))
      ),
    keepProgress: (routines) =>
      write(async (transaction) => {
        await transaction.execAsync("DELETE FROM routine_progress");
        await Promise.all(
          routines.map((routine, position) =>
            transaction.runAsync(
              "INSERT INTO routine_progress (position, routine) VALUES (?, ?)",
              position,
              Schema.encodeSync(RoutineJsonSchema)(routine)
            )
          )
        );
      }),
  };
};

const keepNothing = () => null;

const memoryOnlyCache: PhoneCache = {
  opened: emptyOpenedCache,
  pages: memoryOnlyPageCache,
  keepItems: keepNothing,
  keepOutbox: keepNothing,
  keepTranscriptStart: keepNothing,
  keepEarlierMessagesInTelegram: keepNothing,
  replaceTranscript: keepNothing,
  keepReadCursor: keepNothing,
  keepProgress: keepNothing,
};

export const openPhoneCache = async (
  openDatabase: () => Promise<CacheDatabase>,
  deviceId: DeviceId,
  clock: () => Date
): Promise<PhoneCache> => {
  try {
    const database = await preparedDatabase(
      await openDatabase(),
      deviceId,
      clock
    );
    return cacheOf(
      { database, deviceId, clock },
      await readOpenedCache(database)
    );
  } catch {
    return memoryOnlyCache;
  }
};

export const clearPhoneCache = async (
  openDatabase: () => Promise<CacheDatabase>
) => {
  const database = await openDatabase();
  await database.execAsync(createTables);
  await database.withExclusiveTransactionAsync((transaction) =>
    transaction.execAsync(deleteEveryRow)
  );
  await database.execAsync("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;");
};
