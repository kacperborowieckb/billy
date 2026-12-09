import assert from "node:assert/strict";
import { test } from "node:test";

import { clientMessageIdOf } from "@repo/contracts/transcript";
import { maxTakenFileBytes } from "@repo/contracts/upload";

import { uploadMetadataOf } from "../src/chat/pending-file.ts";
import {
  droppedStoredNames,
  unstoredUploads,
} from "../src/chat/pending-messages.ts";
import {
  chatEntriesOf,
  emptyTranscript,
  unsentTexts,
  withPage,
  withPendingMessage,
} from "../src/chat/transcript-state.ts";

const clientMessageId = clientMessageIdOf(1, new Uint8Array(10));

const memo = {
  name: "Voice memo",
  mediaType: "audio/mp4",
  byteSize: 3,
  recordedByOwner: true,
  durationSeconds: 2.4,
  storedName: "memo.m4a",
};

const withMemo = withPendingMessage(emptyTranscript, {
  clientMessageId,
  text: "",
  file: memo,
});

const storedItem = {
  _tag: "OwnerText",
  itemId: "i1",
  cursor: 1,
  channel: "app",
  recordedAt: new Date(0).toISOString(),
  channelMessageId: clientMessageId,
  text: "",
  file: { fileId: "f1", kind: "voice", name: "Voice message" },
};

test("a pending file is uploaded and never sent as a text frame", () => {
  assert.deepEqual(unsentTexts(withMemo), []);
  assert.equal(unstoredUploads(withMemo.pending).length, 1);
});

test("the metadata of an upload has whole seconds and no empty caption", () => {
  const metadata = uploadMetadataOf({
    clientMessageId,
    text: "",
    file: memo,
  });
  assert.equal(metadata.durationSeconds, 3);
  assert.equal("caption" in metadata, false);
  assert.ok(metadata.byteSize <= maxTakenFileBytes);
});

test("the stored item replaces the pending file, whose copy is then dropped", () => {
  const synced = withPage(withMemo, {
    _tag: "Page",
    read: { _tag: "ReadNewest" },
    items: [storedItem],
    hasMore: false,
  });
  assert.deepEqual(droppedStoredNames(withMemo.pending, synced.pending), [
    "memo.m4a",
  ]);
  const messages = chatEntriesOf(synced, new Date(0)).filter(
    (entry) => entry.kind === "message"
  );
  assert.deepEqual(
    messages.map(({ attachment }) => attachment),
    [{ kind: "kept", fileKind: "voice", name: "Voice message" }]
  );
});
