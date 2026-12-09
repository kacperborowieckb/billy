import assert from "node:assert/strict";
import { test } from "node:test";

import {
  readMarkerOf,
  withChatOpened,
  withChatSeen,
  withOwnerSent,
  withSyncSettled,
} from "../src/chat/read-marker.ts";
import {
  chatEntriesOf,
  emptyTranscript,
  newBillyTexts,
  withPage,
} from "../src/chat/transcript-state.ts";

const at = (minutes) =>
  new Date(Date.UTC(2026, 11, 4, 9, minutes)).toISOString();

const item = (tag, cursor, channel = "app") => ({
  _tag: tag,
  itemId: `i${cursor}`,
  cursor,
  channel,
  recordedAt: at(cursor),
  channelMessageId: `m${cursor}`,
  text: `${tag} ${cursor}`,
});

const page = (read, items) => ({ _tag: "Page", read, items, hasMore: false });

const transcriptOf = (items) =>
  withPage(emptyTranscript, page({ _tag: "ReadNewest" }, items));

const shownOf = (transcript, unreadAfter) =>
  chatEntriesOf(transcript, new Date(at(0)), { unreadAfter }).flatMap(
    (entry) => {
      if (entry.kind === "unread") {
        return ["unread"];
      }
      return entry.kind === "message" ? [entry.text] : [];
    }
  );

test("a Proactive Message that came while the app was closed shows under the unread line", () => {
  const closed = readMarkerOf(2);
  const opened = withChatOpened(closed);
  const transcript = transcriptOf([
    item("OwnerText", 1),
    item("BillyText", 2),
    item("BillyText", 3, "telegram"),
  ]);
  const settled = withSyncSettled(withChatSeen(opened, 3), transcript.items);

  assert.equal(settled.unreadAfter, 2);
  assert.equal(settled.readCursor, 3);
  assert.deepEqual(shownOf(transcript, settled.unreadAfter), [
    "OwnerText 1",
    "BillyText 2",
    "unread",
    "BillyText 3",
  ]);
});

test("the unread line goes above the time separator of the first new message", () => {
  const transcript = transcriptOf([
    item("BillyText", 1),
    item("BillyText", 50),
  ]);

  const kinds = chatEntriesOf(transcript, new Date(at(0)), {
    unreadAfter: 1,
  }).map(({ kind }) => kind);

  assert.deepEqual(kinds, ["time", "message", "unread", "time", "message"]);
});

test("an opening with nothing new shows no unread line, also for a message that comes later", () => {
  const transcript = transcriptOf([item("OwnerText", 1), item("BillyText", 2)]);
  const settled = withSyncSettled(
    withChatOpened(readMarkerOf(2)),
    transcript.items
  );
  const later = withPage(
    transcript,
    page({ _tag: "ReadAfter", cursor: 2 }, [item("BillyText", 3)])
  );

  assert.equal(settled.unreadAfter, undefined);
  assert.equal(shownOf(later, settled.unreadAfter).includes("unread"), false);
});

test("the Owner's own app texts and Billy's reactions are not unread", () => {
  const transcript = transcriptOf([
    item("BillyText", 1),
    item("OwnerText", 2),
    {
      ...item("BillyReaction", 3),
      emoji: "👍",
      reactsToChannelMessageId: "m2",
    },
  ]);

  const settled = withSyncSettled(
    withChatOpened(readMarkerOf(1)),
    transcript.items
  );

  assert.equal(settled.unreadAfter, undefined);
});

test("an edit of an Approval message is not unread, and a new Approval message is", () => {
  const approval = {
    pendingApprovalId: "gate-0000001",
    summary: "Set a Reminder",
  };
  const approvals = {
    _tag: "BillyApprovals",
    itemId: "i2",
    cursor: 2,
    channel: "app",
    recordedAt: at(2),
    approvals: [approval],
  };
  const edited = {
    _tag: "ApprovalsEdited",
    itemId: "i3",
    cursor: 3,
    channel: "app",
    recordedAt: at(3),
    editsItemId: "i2",
    approvals: [{ ...approval, status: "Expired" }],
  };

  const onlyEdit = withSyncSettled(
    withChatOpened(readMarkerOf(2)),
    transcriptOf([item("BillyText", 1), approvals, edited]).items
  );
  const newApproval = withSyncSettled(
    withChatOpened(readMarkerOf(1)),
    transcriptOf([item("BillyText", 1), approvals]).items
  );

  assert.equal(onlyEdit.unreadAfter, undefined);
  assert.equal(newApproval.unreadAfter, 1);
});

test("an Owner text from Telegram is new in the app", () => {
  const transcript = transcriptOf([
    item("BillyText", 1),
    item("OwnerText", 2, "telegram"),
  ]);

  assert.deepEqual(shownOf(transcript, 1), [
    "BillyText 1",
    "unread",
    "OwnerText 2",
  ]);
});

test("a text from the Owner ends the unread line", () => {
  const marker = withChatOpened(readMarkerOf(1));

  assert.equal(withOwnerSent(marker).unreadAfter, undefined);
});

test("the read cursor only moves forward", () => {
  const marker = readMarkerOf(5);

  assert.equal(withChatSeen(marker, 3).readCursor, 5);
  assert.equal(withChatSeen(marker, undefined).readCursor, 5);
  assert.equal(withChatSeen(marker, 7).readCursor, 7);
  assert.equal(withChatSeen(readMarkerOf(undefined), 1).readCursor, 1);
});

test("a first install with no read cursor shows no unread line", () => {
  const transcript = transcriptOf([item("BillyText", 1)]);
  const settled = withSyncSettled(
    withChatOpened(readMarkerOf(undefined)),
    transcript.items
  );

  assert.equal(settled.unreadAfter, undefined);
});

test("the banner names only new texts from Billy after the newest item, never on an older page or the first page", () => {
  const transcript = transcriptOf([item("BillyText", 1), item("BillyText", 2)]);
  const after = page({ _tag: "ReadAfter", cursor: 2 }, [
    item("OwnerText", 3, "telegram"),
    item("BillyText", 4, "telegram"),
  ]);

  assert.deepEqual(
    newBillyTexts(transcript, after).map(({ cursor }) => cursor),
    [4]
  );
  assert.deepEqual(
    newBillyTexts(
      transcript,
      page({ _tag: "ReadBefore", cursor: 1 }, [item("BillyText", 0)])
    ),
    []
  );
  assert.deepEqual(
    newBillyTexts(
      emptyTranscript,
      page({ _tag: "ReadNewest" }, [item("BillyText", 1)])
    ),
    []
  );
});
