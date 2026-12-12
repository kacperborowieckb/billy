import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { clientMessageIdOf } from "@repo/contracts/transcript";

import { transcriptOfCache } from "../src/chat/cached-transcript.ts";
import {
  cacheWindowMillis,
  clearPhoneCache,
  openPhoneCache,
} from "../src/chat/phone-cache.ts";
import {
  olderRead,
  syncRead,
  unsentTexts,
  withPage,
  withPendingMessage,
  withTextStored,
} from "../src/chat/transcript-state.ts";

const now = new Date(Date.UTC(2026, 11, 4, 9, 0));

const daysAgo = (days) =>
  new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();

const billyText = (cursor, recordedAt) => ({
  _tag: "BillyText",
  itemId: `i${cursor}`,
  cursor,
  channel: "telegram",
  recordedAt,
  channelMessageId: `m${cursor}`,
  text: `text ${cursor}`,
});

const routineProgress = (routineId, name) => ({
  routineId,
  name,
  state: "active",
  metrics: [
    {
      metricId: "done-days",
      name: "Done days",
      unit: "days",
      windows: [{ label: "Week", values: [3, 5], delta: "+2 vs last week" }],
    },
  ],
});

const reading = routineProgress("r1", "Read");

const gym = routineProgress("r2", "Gym");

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
    getAllAsync: (source) => Promise.resolve(database.prepare(source).all()),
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

const phoneDatabase = () => {
  const database = nodeDatabase(new DatabaseSync(":memory:"));
  return () => Promise.resolve(database);
};

const phone =
  (openDatabase = phoneDatabase()) =>
  (deviceId, at = now) =>
    openPhoneCache(openDatabase, deviceId, () => at);

const writesDone = () => wait(20);

test("a reopened app syncs after its stored cursor and sends its outbox again with the same client message id", async () => {
  const open = phone();
  const cache = await open("device-1");
  const clientMessageId = clientMessageIdOf(
    now.getTime(),
    new Uint8Array(10).fill(7)
  );
  const items = [billyText(4, daysAgo(1)), billyText(5, daysAgo(0))];
  cache.keepItems(items);
  cache.keepOutbox(
    withPendingMessage(transcriptOfCache(cache.opened.transcript), {
      clientMessageId,
      text: "sent offline",
    }).pending
  );
  cache.keepReadCursor(4);
  await writesDone();

  const reopened = await open("device-1");
  const transcript = transcriptOfCache(reopened.opened.transcript);

  assert.deepEqual(transcript.items, items);
  assert.deepEqual(syncRead(transcript), { _tag: "ReadAfter", cursor: 5 });
  assert.equal(reopened.opened.readCursor, 4);
  assert.deepEqual(unsentTexts(transcript), [
    { _tag: "SendText", clientMessageId, text: "sent offline" },
  ]);
  assert.deepEqual(
    unsentTexts(withTextStored(transcript, clientMessageId)),
    []
  );
});

test("an Approval message and its edit come back from the cache after a restart", async () => {
  const open = phone();
  const cache = await open("device-1");
  const approval = {
    pendingApprovalId: "gate-0000001",
    summary: "Set a Reminder",
    reviewerReason: "It came from a forward",
    serverQuestion: { line: "Which list?", choiceLabels: ["Home"] },
    proposal: {
      choiceLabels: ["Drop it"],
      offersReject: true,
      offersDetails: true,
    },
    isBatch: true,
  };
  const items = [
    {
      _tag: "BillyApprovals",
      itemId: "i4",
      cursor: 4,
      channel: "app",
      recordedAt: daysAgo(1),
      approvals: [approval],
    },
    {
      _tag: "ApprovalsEdited",
      itemId: "i5",
      cursor: 5,
      channel: "app",
      recordedAt: daysAgo(0),
      editsItemId: "i4",
      approvals: [{ ...approval, status: "Rejected" }],
    },
  ];
  cache.keepItems(items);
  await writesDone();

  const reopened = await open("device-1");

  assert.deepEqual(transcriptOfCache(reopened.opened.transcript).items, items);
});

test("an outbox text keeps its reply after a restart and sends it with the same id", async () => {
  const open = phone();
  const cache = await open("device-1");
  const clientMessageId = clientMessageIdOf(
    now.getTime(),
    new Uint8Array(10).fill(5)
  );
  const replyTarget = {
    channelMessageId: "m4",
    quote: { sender: "billy", text: "text 4" },
  };
  const pending = withPendingMessage(
    transcriptOfCache(cache.opened.transcript),
    {
      clientMessageId,
      text: "yes, that one",
      replyTarget,
    }
  );
  cache.keepOutbox(pending.pending);
  await writesDone();

  const reopened = await open("device-1");
  const transcript = transcriptOfCache(reopened.opened.transcript);

  assert.deepEqual(transcript.pending[0]?.replyTarget, replyTarget);
  assert.deepEqual(unsentTexts(transcript), [
    {
      _tag: "SendText",
      clientMessageId,
      text: "yes, that one",
      repliedToChannelMessageId: "m4",
    },
  ]);
});

test("a text that the server stored is not sent again after a restart", async () => {
  const open = phone();
  const cache = await open("device-1");
  const clientMessageId = clientMessageIdOf(
    now.getTime(),
    new Uint8Array(10).fill(3)
  );
  const pending = withPendingMessage(
    transcriptOfCache(cache.opened.transcript),
    {
      clientMessageId,
      text: "hello",
    }
  );
  cache.keepOutbox(withTextStored(pending, clientMessageId).pending);
  await writesDone();

  const reopened = await open("device-1");

  assert.deepEqual(
    unsentTexts(transcriptOfCache(reopened.opened.transcript)),
    []
  );
  assert.equal(reopened.opened.transcript.pending.length, 1);
});

test("the cache drops items older than the window, so a scroll up reads them from the server", async () => {
  const open = phone();
  const cache = await open("device-1");
  cache.keepItems([
    billyText(1, daysAgo(120)),
    billyText(2, daysAgo(91)),
    billyText(3, daysAgo(89)),
  ]);
  cache.keepTranscriptStart(1);
  await writesDone();

  const reopened = await open("device-1");
  const transcript = transcriptOfCache(reopened.opened.transcript);

  assert.equal(cacheWindowMillis, 90 * 24 * 60 * 60 * 1000);
  assert.deepEqual(
    transcript.items.map(({ cursor }) => cursor),
    [3]
  );
  assert.equal(transcript.hasOlder, true);
  assert.deepEqual(olderRead(transcript), { _tag: "ReadBefore", cursor: 3 });
});

test("a cache that reached the start of the transcript keeps that fact while nothing is dropped", async () => {
  const open = phone();
  const cache = await open("device-1");
  cache.keepItems([billyText(1, daysAgo(2))]);
  cache.keepTranscriptStart(1);
  await writesDone();

  const reopened = await open("device-1");
  const transcript = transcriptOfCache(reopened.opened.transcript);

  assert.equal(transcript.hasOlder, false);
  assert.equal(olderRead(transcript), undefined);
});

test("an app-only Owner sees no Telegram line at the start also offline after a restart", async () => {
  const open = phone();
  const cache = await open("device-1");
  cache.keepItems([billyText(1, daysAgo(2))]);
  cache.keepTranscriptStart(1);
  cache.keepEarlierMessagesInTelegram(false);
  await writesDone();

  const reopened = await open("device-1");
  const transcript = transcriptOfCache(reopened.opened.transcript);

  assert.equal(transcript.hasOlder, false);
  assert.equal(transcript.earlierMessagesInTelegram, false);
});

test("a new transcript revision replaces the cached items and keeps the outbox and the read cursor", async () => {
  const open = phone();
  const cache = await open("device-1");
  const clientMessageId = clientMessageIdOf(
    now.getTime(),
    new Uint8Array(10).fill(9)
  );
  cache.keepItems([billyText(1, daysAgo(2)), billyText(2, daysAgo(1))]);
  cache.keepTranscriptStart(1);
  cache.keepReadCursor(2);
  cache.keepOutbox(
    withPendingMessage(transcriptOfCache(cache.opened.transcript), {
      clientMessageId,
      text: "sent offline",
    }).pending
  );
  cache.replaceTranscript("forget-1");
  cache.keepItems([billyText(2, daysAgo(1))]);
  await writesDone();

  const reopened = await open("device-1");
  const transcript = transcriptOfCache(reopened.opened.transcript);

  assert.deepEqual(transcript.items, [billyText(2, daysAgo(1))]);
  assert.equal(transcript.hasOlder, true);
  assert.equal(transcript.transcriptRevision, "forget-1");
  assert.equal(reopened.opened.readCursor, 2);
  assert.deepEqual(
    transcript.pending.map(({ clientMessageId: id }) => id),
    [clientMessageId]
  );
});

test("a cache of another Device is cleared", async () => {
  const open = phone();
  const cache = await open("device-1");
  cache.keepItems([billyText(1, daysAgo(1))]);
  cache.keepReadCursor(1);
  await writesDone();

  const other = await open("device-2");

  assert.deepEqual(other.opened.transcript, {
    items: [],
    pending: [],
    reachedStart: false,
    earlierMessagesInTelegram: true,
  });
  assert.equal(other.opened.readCursor, undefined);
});

test("an app with a broken cache still chats from memory", async () => {
  const cache = await openPhoneCache(
    () => Promise.reject(new Error("disk full")),
    "device-1",
    () => now
  );

  assert.deepEqual(cache.opened.transcript.items, []);
  cache.keepItems([billyText(1, daysAgo(1))]);
  assert.deepEqual(
    withPage(transcriptOfCache(cache.opened.transcript), {
      _tag: "Page",
      read: { _tag: "ReadNewest" },
      items: [billyText(1, daysAgo(1))],
      hasMore: false,
    }).items.length,
    1
  );
});

test("the end of a pairing clears the cache, and a late write of the old cache keeps nothing", async () => {
  const openDatabase = phoneDatabase();
  const open = phone(openDatabase);
  const cache = await open("device-1");
  cache.keepItems([billyText(4, daysAgo(1))]);
  cache.keepReadCursor(4);
  cache.keepProgress([reading]);
  await writesDone();

  await clearPhoneCache(openDatabase);
  cache.keepItems([billyText(5, daysAgo(0))]);
  cache.keepTranscriptStart(4);
  cache.keepProgress([reading]);
  await writesDone();

  const database = await openDatabase();
  const tables = [
    "transcript_items",
    "outbox",
    "routine_progress",
    "cache_facts",
  ];
  const rows = await Promise.all(
    tables.map((table) => database.getAllAsync(`SELECT * FROM ${table}`))
  );
  assert.deepEqual(rows, [[], [], [], []]);
  const reopened = await open("device-1");
  assert.deepEqual(reopened.opened.transcript.items, []);
  assert.equal(reopened.opened.readCursor, undefined);
});

test("the progress of the Routines stays in the cache, and a new list drops a forgotten Routine", async () => {
  const openDatabase = phoneDatabase();
  const open = phone(openDatabase);
  const cache = await open("device-1");
  assert.deepEqual(cache.opened.progress, []);
  cache.keepProgress([reading, gym]);
  await writesDone();
  const reopened = await open("device-1");
  assert.deepEqual(reopened.opened.progress, [reading, gym]);

  cache.keepProgress([gym]);
  await writesDone();

  const afterForget = await open("device-1");
  assert.deepEqual(afterForget.opened.progress, [gym]);
  const database = await openDatabase();
  const rows = await database.getAllAsync(
    "SELECT routine FROM routine_progress"
  );
  assert.equal(
    rows.some(({ routine }) => routine.includes("r1")),
    false
  );
});

test("a file that waits for its upload survives a restart and a clear removes it", async () => {
  const database = new DatabaseSync(":memory:");
  const open = () => Promise.resolve(nodeDatabase(database));
  const deviceId = "device";
  const pending = {
    clientMessageId: clientMessageIdOf(1, new Uint8Array(10)),
    text: "",
    stored: false,
    file: {
      name: "Voice memo",
      mediaType: "audio/mp4",
      byteSize: 3,
      recordedByOwner: true,
      durationSeconds: 2,
      storedName: "memo.m4a",
    },
  };
  const cache = await openPhoneCache(open, deviceId, () => now);
  cache.keepOutbox([pending]);
  await wait(20);

  const reopened = await openPhoneCache(open, deviceId, () => now);
  assert.deepEqual(reopened.opened.transcript.pending, [pending]);

  await clearPhoneCache(open);
  const cleared = await openPhoneCache(open, deviceId, () => now);
  assert.deepEqual(cleared.opened.transcript.pending, []);
});
