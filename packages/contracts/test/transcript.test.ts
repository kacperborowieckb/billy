import assert from "node:assert/strict";
import { test } from "node:test";

import { Option, Schema } from "effect";

import { clientFrameOfText, serverFrameOfText } from "../src/device-socket.ts";
import {
  ClientMessageIdSchema,
  clientMessageIdOf,
  ownerTextMaxLength,
} from "../src/transcript.ts";

const randomOf = (fill: number) => new Uint8Array(10).fill(fill);

test("a client message id is a UUID v7 that starts with its time", () => {
  const unixMillis = Date.UTC(2026, 11, 4);
  const id = clientMessageIdOf(unixMillis, randomOf(255));
  const millisHex = unixMillis.toString(16).padStart(12, "0");

  assert.match(
    id,
    /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u
  );
  assert.equal(
    id.slice(0, 13),
    `${millisHex.slice(0, 8)}-${millisHex.slice(8)}`
  );
  assert.ok(
    clientMessageIdOf(1, randomOf(0)) < clientMessageIdOf(2, randomOf(0))
  );
});

test("a client message id that is not a UUID v7 is refused", () => {
  const decode = Schema.decodeUnknownOption(ClientMessageIdSchema);

  assert.ok(Option.isNone(decode("0190a0a0-0000-4000-8000-000000000000")));
  assert.ok(Option.isNone(decode("not-a-uuid")));
  assert.ok(Option.isSome(decode(clientMessageIdOf(1, randomOf(7)))));
});

test("a SendText frame needs a UUID v7 and a text of 1 to 4096 characters", () => {
  const clientMessageId = clientMessageIdOf(Date.now(), randomOf(3));
  const frameOf = (text: string) =>
    clientFrameOfText(
      JSON.stringify({ _tag: "SendText", clientMessageId, text })
    );

  assert.ok(Option.isSome(frameOf("Hi Billy")));
  assert.ok(Option.isSome(frameOf("x".repeat(ownerTextMaxLength))));
  assert.ok(Option.isNone(frameOf("")));
  assert.ok(Option.isNone(frameOf("  \n ")));
  assert.ok(Option.isNone(frameOf("x".repeat(ownerTextMaxLength + 1))));
  assert.ok(
    Option.isNone(
      clientFrameOfText(
        JSON.stringify({ _tag: "SendText", clientMessageId: "1", text: "Hi" })
      )
    )
  );
});

test("a SendText frame can name the message that it replies to", () => {
  const clientMessageId = clientMessageIdOf(Date.now(), randomOf(4));
  const frameOf = (repliedToChannelMessageId: string) =>
    clientFrameOfText(
      JSON.stringify({
        _tag: "SendText",
        clientMessageId,
        text: "Why?",
        repliedToChannelMessageId,
      })
    );

  assert.ok(Option.isSome(frameOf("0190a0a0-0000-7000-8000-000000000000")));
  assert.ok(Option.isNone(frameOf("")));
  assert.ok(Option.isNone(frameOf("x".repeat(65))));
});

test("the app reads a document by its item id and gets its text or no document", () => {
  assert.ok(
    Option.isSome(
      clientFrameOfText(JSON.stringify({ _tag: "ReadDocument", itemId: "d" }))
    )
  );
  const document = {
    _tag: "Document",
    itemId: "d",
    filename: "approval-1.txt",
    text: "{}",
  };
  assert.deepEqual(
    serverFrameOfText(JSON.stringify(document)),
    Option.some(document)
  );
  assert.ok(
    Option.isSome(
      serverFrameOfText(JSON.stringify({ _tag: "NoDocument", itemId: "d" }))
    )
  );
});

test("a read frame needs a cursor of 1 or more", () => {
  assert.ok(
    Option.isSome(clientFrameOfText(JSON.stringify({ _tag: "ReadNewest" })))
  );
  assert.ok(
    Option.isSome(
      clientFrameOfText(JSON.stringify({ _tag: "ReadBefore", cursor: 7 }))
    )
  );
  assert.ok(
    Option.isNone(
      clientFrameOfText(JSON.stringify({ _tag: "ReadAfter", cursor: 0 }))
    )
  );
  assert.ok(
    Option.isNone(
      clientFrameOfText(JSON.stringify({ _tag: "ReadAfter", cursor: 1.5 }))
    )
  );
});

test("a Page frame carries the items of each kind", () => {
  const page = {
    _tag: "Page",
    read: { _tag: "ReadNewest" },
    hasMore: false,
    items: [
      {
        _tag: "OwnerText",
        itemId: "a",
        cursor: 1,
        channel: "telegram",
        recordedAt: "2026-12-04T10:00:00.000Z",
        channelMessageId: "12",
        text: "Hi",
      },
      {
        _tag: "BillyText",
        itemId: "b",
        cursor: 2,
        channel: "app",
        recordedAt: "2026-12-04T10:00:01.000Z",
        channelMessageId: "b",
        text: "Hello",
        repliedTo: {
          channelMessageId: "12",
          quoted: { from: "Owner", excerpt: "Hi" },
        },
      },
      {
        _tag: "BillyReaction",
        itemId: "c",
        cursor: 3,
        channel: "app",
        recordedAt: "2026-12-04T10:00:02.000Z",
        reactsToChannelMessageId: "12",
        emoji: "👍",
      },
      {
        _tag: "BillyDocument",
        itemId: "d",
        cursor: 4,
        channel: "telegram",
        recordedAt: "2026-12-04T10:00:03.000Z",
        channelMessageId: "13",
        filename: "approval-1.txt",
      },
      {
        _tag: "OwnerText",
        itemId: "e",
        cursor: 5,
        channel: "app",
        recordedAt: "2026-12-04T10:00:04.000Z",
        channelMessageId: "e",
        text: "Why?",
        repliedTo: { channelMessageId: "gone" },
      },
    ],
  };

  assert.deepEqual(serverFrameOfText(JSON.stringify(page)), Option.some(page));
  assert.ok(
    Option.isNone(
      serverFrameOfText(
        JSON.stringify({
          ...page,
          items: [{ ...page.items[0], channel: "sms" }],
        })
      )
    )
  );
});

test("a Typing frame can carry the cursor that it follows", () => {
  assert.ok(
    Option.isSome(serverFrameOfText(JSON.stringify({ _tag: "Typing" })))
  );
  assert.ok(
    Option.isSome(
      serverFrameOfText(JSON.stringify({ _tag: "Typing", afterCursor: 3 }))
    )
  );
  assert.ok(
    Option.isNone(
      serverFrameOfText(JSON.stringify({ _tag: "Typing", afterCursor: 0 }))
    )
  );
});

test("Approval items and press frames read back, and a press needs a UUID v7 and a known answer", () => {
  const pressId = clientMessageIdOf(Date.now(), randomOf(9));
  const approval = {
    pendingApprovalId: "abcdefghijkl",
    summary: "Set a Reminder",
    serverQuestion: { line: "Which list?", choiceLabels: ["Home"] },
    status: "Declined",
  };
  const server = [
    { _tag: "PressStored", pressId },
    { _tag: "PressAnswered", pressId, notice: "This expired" },
    {
      _tag: "Page",
      read: { _tag: "ReadNewest" },
      items: [
        {
          _tag: "BillyApprovals",
          itemId: "i1",
          cursor: 1,
          channel: "app",
          recordedAt: "2026-12-04T09:00:00.000Z",
          approvals: [{ ...approval, isBatch: true }],
        },
        {
          _tag: "ApprovalsEdited",
          itemId: "i2",
          cursor: 2,
          channel: "app",
          recordedAt: "2026-12-04T09:01:00.000Z",
          editsItemId: "i1",
          approvals: [approval],
        },
      ],
      hasMore: false,
    },
  ];
  for (const frame of server) {
    assert.deepEqual(
      Option.getOrUndefined(serverFrameOfText(JSON.stringify(frame))),
      frame
    );
  }
  const press = {
    _tag: "PressApproval",
    pressId,
    itemId: "i1",
    pendingApprovalId: "abcdefghijkl",
    answer: "choose",
    choice: 0,
  };
  const pressOf = (frame: object) =>
    clientFrameOfText(JSON.stringify({ ...press, ...frame }));

  assert.deepEqual(Option.getOrUndefined(pressOf({})), press);
  assert.ok(
    Option.isSome(
      clientFrameOfText(
        JSON.stringify({
          _tag: "ShowApprovalDetails",
          pressId,
          pendingApprovalId: "abcdefghijkl",
        })
      )
    )
  );
  assert.ok(Option.isNone(pressOf({ pressId: "press-1" })));
  assert.ok(Option.isNone(pressOf({ answer: "maybe" })));
  assert.ok(Option.isNone(pressOf({ choice: -1 })));
  assert.ok(Option.isNone(pressOf({ choice: 1.5 })));
});
