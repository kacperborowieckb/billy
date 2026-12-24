import assert from "node:assert/strict";
import { test } from "node:test";

import { clientMessageIdOf } from "@repo/contracts/transcript";

import { separatorText } from "../src/chat/separator-text.ts";
import { idleSync, syncDone, syncWanted } from "../src/chat/sync-gate.ts";
import {
  isPageOfReplacedTranscript,
  withTranscriptRevision,
} from "../src/chat/transcript-revision.ts";
import {
  answersTyping,
  chatEntriesOf,
  emptyTranscript,
  followUpRead,
  olderRead,
  syncRead,
  withConnectionOpened,
  withOlderRead,
  earlierMessageText,
  sendTextFrameOf,
  withPage,
  withPendingMessage,
} from "../src/chat/transcript-state.ts";

const at = (minutes) =>
  new Date(Date.UTC(2026, 11, 4, 9, minutes)).toISOString();

const ownerText = (
  cursor,
  text,
  { channelMessageId = `m${cursor}`, channel = "app" } = {}
) => ({
  _tag: "OwnerText",
  itemId: `i${cursor}`,
  cursor,
  channel,
  recordedAt: at(cursor),
  channelMessageId,
  text,
});

const reaction = ({
  cursor,
  reactsToChannelMessageId,
  emoji,
  channel = "app",
}) => ({
  _tag: "BillyReaction",
  itemId: `i${cursor}`,
  cursor,
  channel,
  recordedAt: at(cursor),
  reactsToChannelMessageId,
  emoji,
});

const billyText = (cursor, text, channel = "app") => ({
  _tag: "BillyText",
  itemId: `i${cursor}`,
  cursor,
  channel,
  recordedAt: at(cursor),
  channelMessageId: `i${cursor}`,
  text,
});

const page = (read, items, hasMore) => ({ _tag: "Page", read, items, hasMore });

const connected = (fields = {}) => ({
  _tag: "Connected",
  deviceId: "d",
  ...fields,
});

const messagesOf = (state) =>
  chatEntriesOf(state, new Date(at(0)))
    .filter((entry) => entry.kind === "message")
    .map(({ sender, text, isPending }) => ({
      sender,
      text,
      ...(isPending ? { isPending } : {}),
    }));

test("a page card shows its name and its picture, and opens its page", () => {
  const pageId = "0d9f0f0e-6f0b-4c55-9d0a-0b6a1f1c2d3e";
  const document = {
    _tag: "BillyDocument",
    itemId: "i1",
    cursor: 1,
    channel: "telegram",
    recordedAt: at(1),
    channelMessageId: "m1",
    filename: "Half marathon.jpg",
    caption: "Half marathon",
    pageId,
  };
  const state = withPage(
    emptyTranscript,
    page(
      { _tag: "ReadNewest" },
      [document, { ...billyText(2, "Reading"), pageId }],
      false
    )
  );

  const cards = chatEntriesOf(state, new Date(at(0)))
    .filter((entry) => entry.kind === "message")
    .map(({ text, attachment, pageCard }) => ({ text, attachment, pageCard }));

  assert.deepEqual(cards, [
    {
      text: "Half marathon",
      attachment: undefined,
      pageCard: { pageId, pictureItemId: "i1" },
    },
    { text: "Reading", attachment: undefined, pageCard: { pageId } },
  ]);
});

test("the first sync reads the newest page, and later syncs read after the newest item", () => {
  assert.deepEqual(syncRead(emptyTranscript), { _tag: "ReadNewest" });
  const state = withPage(
    emptyTranscript,
    page(
      { _tag: "ReadNewest" },
      [ownerText(4, "hi"), billyText(5, "hello")],
      true
    )
  );
  assert.deepEqual(syncRead(state), { _tag: "ReadAfter", cursor: 5 });
  assert.equal(state.hasOlder, true);
  assert.deepEqual(olderRead(state), { _tag: "ReadBefore", cursor: 4 });
});

test("an older page that reaches the start ends older reads", () => {
  const newest = withPage(
    emptyTranscript,
    page({ _tag: "ReadNewest" }, [billyText(3, "c")], true)
  );
  const all = withPage(
    newest,
    page(
      { _tag: "ReadBefore", cursor: 3 },
      [ownerText(1, "a"), billyText(2, "b")],
      false
    )
  );
  assert.equal(all.hasOlder, false);
  assert.equal(olderRead(all), undefined);
  assert.deepEqual(
    all.items.map(({ cursor }) => cursor),
    [1, 2, 3]
  );
});

test("a page after the newest item that has more asks for the next one", () => {
  const next = followUpRead(
    page(
      { _tag: "ReadAfter", cursor: 2 },
      [billyText(3, "c"), billyText(4, "d")],
      true
    )
  );
  assert.deepEqual(next, { _tag: "ReadAfter", cursor: 4 });
  assert.equal(
    followUpRead(page({ _tag: "ReadNewest" }, [billyText(3, "c")], true)),
    undefined
  );
});

test("an item that arrives twice shows once", () => {
  const once = withPage(
    emptyTranscript,
    page({ _tag: "ReadNewest" }, [ownerText(1, "hi")], false)
  );
  const twice = withPage(
    once,
    page(
      { _tag: "ReadAfter", cursor: 0 },
      [ownerText(1, "hi"), billyText(2, "hello")],
      false
    )
  );
  assert.deepEqual(messagesOf(twice), [
    { sender: "you", text: "hi" },
    { sender: "billy", text: "hello" },
  ]);
});

test("a pending text shows until its stored item arrives", () => {
  const clientMessageId = clientMessageIdOf(1, new Uint8Array(10));
  const sent = withPendingMessage(
    withPage(emptyTranscript, page({ _tag: "ReadNewest" }, [], false)),
    { clientMessageId, text: "buy milk" }
  );
  assert.deepEqual(messagesOf(sent), [
    { sender: "you", text: "buy milk", isPending: true },
  ]);
  const stored = withPage(
    sent,
    page(
      { _tag: "ReadNewest" },
      [ownerText(7, "buy milk", { channelMessageId: clientMessageId })],
      false
    )
  );
  assert.deepEqual(stored.pending, []);
  assert.deepEqual(messagesOf(stored), [{ sender: "you", text: "buy milk" }]);
});

test("the messages of both Channels show in order, and a reaction item adds no message", () => {
  const state = withPage(
    emptyTranscript,
    page(
      { _tag: "ReadNewest" },
      [
        ownerText(1, "hi from Telegram", {
          channelMessageId: "77",
          channel: "telegram",
        }),
        billyText(2, "hello", "telegram"),
        ownerText(3, "thanks", { channelMessageId: "abc" }),
        {
          _tag: "BillyReaction",
          itemId: "i4",
          cursor: 4,
          channel: "app",
          recordedAt: at(4),
          reactsToChannelMessageId: "abc",
          emoji: "👍",
        },
      ],
      false
    )
  );
  assert.deepEqual(messagesOf(state), [
    { sender: "you", text: "hi from Telegram" },
    { sender: "billy", text: "hello" },
    { sender: "you", text: "thanks" },
  ]);
});

test("a time separator starts the chat and each gap of 30 minutes", () => {
  const state = withPage(
    emptyTranscript,
    page(
      { _tag: "ReadNewest" },
      [ownerText(1, "a"), billyText(2, "b"), ownerText(45, "c")],
      false
    )
  );
  const kinds = chatEntriesOf(state, new Date(at(0))).map(({ kind }) => kind);
  assert.deepEqual(kinds, ["time", "message", "message", "time", "message"]);
});

test("a separator names today, yesterday, or the date", () => {
  const now = new Date(2026, 11, 4, 12, 0);
  assert.equal(separatorText(new Date(2026, 11, 4, 8, 5), now), "Today 8:05");
  assert.equal(
    separatorText(new Date(2026, 11, 3, 18, 40), now),
    "Yesterday 18:40"
  );
  assert.equal(
    separatorText(new Date(2026, 10, 30, 9, 0), now),
    "30.11.2026 9:00"
  );
});

test("an older read that a closed socket never answered is free again after the next connect", () => {
  const newest = withPage(
    emptyTranscript,
    page({ _tag: "ReadNewest" }, [billyText(3, "c")], true)
  );
  const waiting = withOlderRead(newest);
  assert.equal(olderRead(waiting), undefined);
  assert.deepEqual(olderRead(withConnectionOpened(waiting, connected())), {
    _tag: "ReadBefore",
    cursor: 3,
  });
});

test("the Telegram start line shows unless the Personal Agent says the Owner has no Telegram conversation", () => {
  assert.equal(emptyTranscript.earlierMessagesInTelegram, true);
  assert.equal(
    withConnectionOpened(emptyTranscript, connected())
      .earlierMessagesInTelegram,
    true
  );
  assert.equal(
    withConnectionOpened(
      emptyTranscript,
      connected({ earlierMessagesInTelegram: false })
    ).earlierMessagesInTelegram,
    false
  );
});

test("a new transcript revision drops the shown items, so the next sync reads the newest page again", () => {
  const shown = withPendingMessage(
    withPage(
      emptyTranscript,
      page(
        { _tag: "ReadNewest" },
        [billyText(3, "forget preview"), billyText(4, "done")],
        true
      )
    ),
    { clientMessageId: "c1", text: "still waiting" }
  );

  const replaced = withConnectionOpened(
    shown,
    connected({ transcriptRevision: "forget-1" })
  );

  assert.deepEqual(replaced.items, []);
  assert.equal(replaced.hasOlder, undefined);
  assert.equal(replaced.transcriptRevision, "forget-1");
  assert.deepEqual(replaced.pending, shown.pending);
  assert.deepEqual(syncRead(replaced), { _tag: "ReadNewest" });
  assert.equal(
    withConnectionOpened(
      replaced,
      connected({ transcriptRevision: "forget-1" })
    ).transcriptRevision,
    "forget-1"
  );
  const reread = withPage(
    replaced,
    page({ _tag: "ReadNewest" }, [billyText(4, "done")], false)
  );
  assert.deepEqual(
    withTranscriptRevision(reread, "forget-1").items,
    reread.items
  );
  assert.equal(withTranscriptRevision(reread, "forget-2").items.length, 0);
});

test("a Personal Agent without a transcript revision keeps the shown items", () => {
  const shown = withPage(
    emptyTranscript,
    page({ _tag: "ReadNewest" }, [billyText(3, "c")], true)
  );

  assert.deepEqual(withConnectionOpened(shown, connected()).items, shown.items);
  assert.deepEqual(withTranscriptRevision(shown, undefined).items, shown.items);
});

test("a page read before the transcript was replaced is not shown", () => {
  const replaced = withTranscriptRevision(
    withPage(
      emptyTranscript,
      page({ _tag: "ReadNewest" }, [billyText(3, "c")], true)
    ),
    "forget-1"
  );
  const staleAfter = page(
    { _tag: "ReadAfter", cursor: 3 },
    [billyText(4, "d")],
    false
  );
  const staleBefore = page(
    { _tag: "ReadBefore", cursor: 3 },
    [billyText(2, "b")],
    false
  );
  const newest = page({ _tag: "ReadNewest" }, [billyText(4, "d")], false);

  assert.equal(isPageOfReplacedTranscript(replaced, staleAfter), true);
  assert.equal(isPageOfReplacedTranscript(replaced, staleBefore), true);
  assert.equal(isPageOfReplacedTranscript(replaced, newest), false);
  assert.equal(
    isPageOfReplacedTranscript(withPage(replaced, newest), staleAfter),
    false
  );
});

test("typing ends only for an app text from Billy after the cursor of the Typing frame", () => {
  const readAfter = { _tag: "ReadAfter", cursor: 1 };
  assert.equal(
    answersTyping(page(readAfter, [billyText(4, "earlier answer")], false), 4),
    false
  );
  assert.equal(
    answersTyping(page(readAfter, [billyText(5, "hi", "telegram")], false), 4),
    false
  );
  assert.equal(
    answersTyping(page(readAfter, [billyText(5, "the answer")], false), 4),
    true
  );
  assert.equal(
    answersTyping(
      page(readAfter, [billyText(1, "the first answer")], false),
      undefined
    ),
    true
  );
});

test("a sync wanted while one runs waits and runs once after it, so two newest pages never overlap", () => {
  const first = syncWanted(idleSync);
  assert.equal(first.sends, true);
  const during = syncWanted(first.gate);
  assert.equal(during.sends, false);
  const again = syncWanted(during.gate);
  assert.equal(again.sends, false);
  const done = syncDone(again.gate);
  assert.equal(done.sendsAgain, true);
  const finished = syncDone(done.gate);
  assert.equal(finished.sendsAgain, false);
  assert.deepEqual(finished.gate, idleSync);
});

const messagesWithExtras = (state) =>
  chatEntriesOf(state, new Date(at(0)))
    .filter((entry) => entry.kind === "message")
    .map(({ text, quote, reaction: emoji, attachment, replyTarget }) => ({
      text,
      ...(quote ? { quote } : {}),
      ...(emoji ? { reaction: emoji } : {}),
      ...(attachment ? { attachment } : {}),
      ...(replyTarget ? { replyTo: replyTarget.channelMessageId } : {}),
    }));

test("a reaction of Billy shows on the message of its Channel that it reacts to", () => {
  const state = withPage(
    emptyTranscript,
    page(
      { _tag: "ReadNewest" },
      [
        ownerText(1, "done", { channelMessageId: "77", channel: "telegram" }),
        ownerText(2, "done too", { channelMessageId: "77" }),
        reaction({
          cursor: 3,
          reactsToChannelMessageId: "77",
          emoji: "👌",
          channel: "telegram",
        }),
        reaction({
          cursor: 4,
          reactsToChannelMessageId: "missing",
          emoji: "🔥",
        }),
      ],
      false
    )
  );

  assert.deepEqual(
    messagesWithExtras(state).map(({ text, reaction: emoji }) => ({
      text,
      emoji,
    })),
    [
      { text: "done", emoji: "👌" },
      { text: "done too", emoji: undefined },
    ]
  );
});

test("a reply shows the quoted message, or Earlier message when the quote is unknown", () => {
  const state = withPage(
    emptyTranscript,
    page(
      { _tag: "ReadNewest" },
      [
        {
          ...billyText(1, "Lunch is at noon"),
          repliedTo: {
            channelMessageId: "m0",
            quoted: { from: "Owner", excerpt: "what about lunch?" },
          },
        },
        {
          ...ownerText(2, "why?"),
          repliedTo: { channelMessageId: "gone" },
        },
      ],
      false
    )
  );

  assert.deepEqual(
    messagesWithExtras(state).map(({ quote }) => quote),
    [
      { sender: "you", text: "what about lunch?" },
      { sender: "billy", text: earlierMessageText },
    ]
  );
});

test("a document shows as a file item that names its item id", () => {
  const state = withPage(
    emptyTranscript,
    page(
      { _tag: "ReadNewest" },
      [
        {
          _tag: "BillyDocument",
          itemId: "doc-1",
          cursor: 1,
          channel: "telegram",
          recordedAt: at(1),
          channelMessageId: "601",
          filename: "approval-1.txt",
        },
      ],
      false
    )
  );

  assert.deepEqual(messagesWithExtras(state), [
    {
      text: "",
      attachment: {
        kind: "file",
        name: "approval-1.txt",
        documentItemId: "doc-1",
      },
    },
  ]);
});

test("the Owner can reply only to a message of the app, and the reply names it in the frame", () => {
  const state = withPage(
    emptyTranscript,
    page(
      { _tag: "ReadNewest" },
      [
        ownerText(1, "from Telegram", {
          channelMessageId: "77",
          channel: "telegram",
        }),
        billyText(2, "from the app"),
      ],
      false
    )
  );
  const [telegramMessage, appMessage] = chatEntriesOf(
    state,
    new Date(at(0))
  ).filter((entry) => entry.kind === "message");
  assert.equal(telegramMessage.replyTarget, undefined);
  assert.deepEqual(appMessage.replyTarget, {
    channelMessageId: "i2",
    quote: { sender: "billy", text: "from the app" },
  });

  const clientMessageId = clientMessageIdOf(1, new Uint8Array(10));
  const pending = withPendingMessage(state, {
    clientMessageId,
    text: "why?",
    replyTarget: appMessage.replyTarget,
  });
  const [pendingText] = pending.pending;

  assert.deepEqual(sendTextFrameOf(pendingText), {
    _tag: "SendText",
    clientMessageId,
    text: "why?",
    repliedToChannelMessageId: "i2",
  });
  assert.deepEqual(messagesWithExtras(pending).at(-1), {
    text: "why?",
    quote: { sender: "billy", text: "from the app" },
  });
});

test("an Owner proof link of either Channel shows as a Billy button that opens its edge path", () => {
  const link = (cursor, channel) => ({
    _tag: "BillyOwnerProofLink",
    itemId: `i${cursor}`,
    cursor,
    channel,
    recordedAt: at(cursor),
    channelMessageId: `i${cursor}`,
    label: "Connect Notion",
    edgePath: "/mcp/connect?c=notion&r=ab",
  });
  const state = withPage(
    emptyTranscript,
    page({ _tag: "ReadNewest" }, [link(1, "app"), link(2, "telegram")], false)
  );

  const shown = chatEntriesOf(state, new Date(at(0)))
    .filter((entry) => entry.kind === "message")
    .map(({ sender, ownerProofLink }) => ({ sender, ownerProofLink }));

  assert.deepEqual(shown, [
    {
      sender: "billy",
      ownerProofLink: {
        label: "Connect Notion",
        edgePath: "/mcp/connect?c=notion&r=ab",
      },
    },
    {
      sender: "billy",
      ownerProofLink: {
        label: "Connect Notion",
        edgePath: "/mcp/connect?c=notion&r=ab",
      },
    },
  ]);
});

test("an edit of a Billy text replaces its text and Undo buttons", () => {
  const button = { receiptItemId: "u1", label: "Undo" };
  const state = withPage(
    emptyTranscript,
    page(
      { _tag: "ReadNewest" },
      [
        { ...billyText(1, "Done: x"), undoButtons: [button] },
        {
          ...billyText(2, "Undone: x"),
          _tag: "BillyTextEdited",
          editsItemId: "i1",
          undoButtons: [],
        },
      ],
      false
    )
  );
  const messages = chatEntriesOf(state, new Date()).filter(
    (entry) => entry.kind === "message"
  );
  assert.deepEqual(
    messages.map(({ text, undoButtons }) => [text, undoButtons]),
    [["Undone: x", []]]
  );
});
