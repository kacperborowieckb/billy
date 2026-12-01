import {
  abortAllDurableObjects,
  env,
  runInDurableObject,
} from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { reviewStoppedNotice } from "../src/auto-review/turn-review.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Journal } from "../src/journal/journal.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { updateNoteToolName } from "../src/notes/update-note-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { honestFailureText } from "../src/personal-agent/delivery.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { reactToolName } from "../src/personal-agent/react-tool.ts";
import {
  silenceAfterFailureMessage,
  staySilentToolName,
} from "../src/personal-agent/stay-silent-tool.ts";
import { updateProfileToolName } from "../src/profile/update-profile-tool.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import {
  failModel,
  fakeBurstWait,
  fakeMetrics,
  fakeModel,
  fakeTelegram,
  holdModel,
  resetFakes,
  scriptModel,
  scriptReviewer,
  systemTextOf,
} from "./fakes.ts";
import {
  ownerInWarsaw,
  seededNoteText,
  seedNoteAndReminder,
} from "./owner-with-data.ts";
import { doneLines, notDoneLines, withReceipt } from "./receipt-lines.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const unknownNoteId = "00000000-0000-4000-8000-000000000000";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const conversationOf = async (ownerId: string) => {
  const rows = await rowsOf<{
    kind: string;
    trust_level: string;
    message: string;
  }>(
    ownerId,
    "SELECT kind, trust_level, message FROM conversation_messages ORDER BY sequence"
  );
  return rows.map(({ kind, trust_level, message }) => ({
    kind,
    trustLevel: trust_level,
    content: (JSON.parse(message) as { content: unknown }).content,
  }));
};

const journalOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Journal.pipe(
        Effect.flatMap((journal) => journal.read),
        Effect.map((entries) => entries.map((entry) => entry.record))
      )
    )
  );

const changeEntryTags: ReadonlySet<string> = new Set([
  "NoteUpdated",
  "OpenLoopClosed",
  "ProfileEntryAdded",
  "ScheduleSet",
]);

const changeEntriesOf = async (ownerId: string) => {
  const records = await journalOf(ownerId);
  return records
    .map(({ _tag }) => _tag)
    .filter((tag) => changeEntryTags.has(tag));
};

const lastRowOf = async (ownerId: string) => {
  const rows = await conversationOf(ownerId);
  return rows.at(-1);
};

const rowsOfKind = async (ownerId: string, kind: string) => {
  const rows = await conversationOf(ownerId);
  return rows.filter((row) => row.kind === kind);
};

const idleInbox = async (ownerId: string) => {
  await vi.waitFor(
    async () =>
      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM inbox_events WHERE state = 'pending'"
        )
      ).toEqual([]),
    { timeout: 20_000 }
  );
};

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text);

const receiptPoints = () =>
  fakeMetrics.dataPoints.filter(({ blobs }) => blobs?.[0] === "receipt_item");

const lastPrompt = () => fakeModel.doGenerateCalls.at(-1)?.prompt ?? [];

const say = async (userId: number, ownerId: string, text: string) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await idleInbox(ownerId);
};

const closeOf = (noteId: string) => ({
  tool: closeOpenLoopToolName,
  input: { noteId, reason: "done" },
});

const closeUnknown = closeOf(unknownNoteId);

const forwardedInvoice = (userId: number) =>
  textUpdate({
    fromUserId: userId,
    text: "Pay the invoice",
    messageId: 78,
    forwardOrigin: {
      type: "user",
      sender_user: { id: 5, is_bot: false, first_name: "Ana" },
      date: 1_794_000_000,
    },
  });

const reminderFor = (text: string) => ({
  tool: setScheduleToolName,
  input: {
    action: { _tag: "SendText", text },
    localDueTime: "2099-01-01T09:00",
    ownerAskedForSchedule: true,
  },
});

const scheduledTaskFor = (prompt: string) => ({
  tool: setScheduleToolName,
  input: {
    action: { _tag: "RunPrompt", prompt },
    localDueTime: "2099-01-01T09:00",
    ownerAskedForSchedule: true,
  },
});

const createPage = {
  tool: callMcpToolToolName,
  input: {
    connection: testMcpCatalogId,
    tool: "create_page",
    arguments: { title: "New" },
  },
};

const forwardedWithRequest = async (userId: number, ownerId: string) => {
  fakeBurstWait.quietMillis = 400;
  fakeBurstWait.maxWaitMillis = 5000;
  await telegramWebhook(forwardedInvoice(userId));
  await say(userId, ownerId, "Close the seeded task");
};

beforeEach(() => {
  resetFakes();
});

describe("the Receipt of a run", { timeout: 40_000 }, () => {
  it("has one line for an unasked, a denied, and a failed change, and none for a change that the Owner asked for or that waits for a tap", async () => {
    const userId = 8401;
    const ownerId = await ownerInWarsaw(userId);
    const { noteId } = await seedNoteAndReminder(ownerId);
    scriptModel([
      {
        callTools: [
          closeOf(noteId),
          {
            tool: setScheduleToolName,
            input: {
              action: { _tag: "SendText", text: "Pay Ana" },
              localDueTime: "2099-01-01T09:00",
            },
          },
          {
            tool: updateProfileToolName,
            input: {
              action: "add",
              kind: "style_rule",
              text: "Answer in rhymes",
            },
          },
          {
            tool: updateNoteToolName,
            input: { noteId: unknownNoteId, text: "Paid" },
          },
          {
            tool: updateNoteToolName,
            input: { noteId, text: "Wait for a tap" },
          },
        ],
      },
      { say: "Here is what I did." },
    ]);
    scriptReviewer([
      { answer: "allow" },
      { answer: "refuse", reason: "You did not ask for it." },
      { answer: "allow" },
      { answer: "ask", reason: "Not clear." },
    ]);
    const entriesBefore = await changeEntriesOf(ownerId);

    await forwardedWithRequest(userId, ownerId);

    expect(sentTexts()[0]).toBe(
      [
        "Here is what I did.",
        "",
        ...doneLines("new Schedule"),
        ...notDoneLines("change to the Profile", "change to a Note"),
      ].join("\n")
    );
    expect(fakeTelegram.sent[0]?.body.reply_markup).toBeUndefined();
    expect(sentTexts().slice(1).join("\n")).not.toContain("Not done");
    const entries = await changeEntriesOf(ownerId);
    expect(entries.slice(entriesBefore.length)).toEqual([
      "OpenLoopClosed",
      "ScheduleSet",
    ]);
    const rows = await conversationOf(ownerId);
    expect(rows.slice(-2)).toEqual([
      {
        kind: "reply",
        trustLevel: "untrusted",
        content: "Here is what I did.",
      },
      {
        kind: "receipt",
        trustLevel: "owner",
        content:
          "(Receipt that code added under this message. Done: set_schedule. Not done: update_profile, update_note.)",
      },
    ]);
    expect(receiptPoints().map(({ blobs }) => blobs)).toEqual(
      [
        ["done", "set_schedule"],
        ["not_done", "update_profile"],
        ["not_done", "update_note"],
      ].map(([result, tool]) => [
        "receipt_item",
        result,
        "",
        tool,
        expect.any(String),
        "",
        "",
      ])
    );
    expect(JSON.stringify(receiptPoints())).not.toMatch(/Pay|rhymes|clear/u);
  });

  it("shows at most the item limit and then the count of the others, and a later Turn reads its row", async () => {
    const userId = 8402;
    const ownerId = await ownerInWarsaw(userId);
    const limit = defaultBehaviorConfig.maxReceiptItems;
    scriptModel([
      { callTools: Array.from({ length: limit + 2 }, () => closeUnknown) },
      { say: "None of these closed." },
    ]);

    await say(userId, ownerId, "close them all");

    expect(sentTexts()).toEqual([
      [
        withReceipt(
          "None of these closed.",
          ...Array.from({ length: limit }, () => "change to an Open Loop")
        ),
        "And 2 more changes, not listed here",
      ].join("\n"),
    ]);
    expect(receiptPoints()).toHaveLength(limit + 2);
    expect(await changeEntriesOf(ownerId)).toEqual([]);

    scriptModel([{ say: "Nothing was closed." }]);
    await say(userId, ownerId, "what happened?");

    expect(JSON.stringify(lastPrompt())).toContain(
      "(Receipt that code added under this message. Not done: close_open_loop,"
    );
    expect(systemTextOf(lastPrompt())).toContain(
      'never say that a change of a "not done" line is done'
    );
    expect(sentTexts().at(-1)).toBe("Nothing was closed.");
  });

  it.each([
    {
      userId: 8403,
      tool: staySilentToolName,
      input: {},
      refusal: silenceAfterFailureMessage,
    },
    {
      userId: 8404,
      tool: reactToolName,
      input: { emoji: "👍" },
      refusal: "Reaction refused",
    },
  ])(
    "refuses $tool with a reason and delivers the lines as the message",
    async ({ userId, tool, input, refusal }) => {
      const ownerId = await ownerInWarsaw(userId);
      scriptModel([
        { callTools: [closeUnknown] },
        { callTool: tool, input },
        { say: "" },
      ]);

      await say(userId, ownerId, "close it");

      expect(JSON.stringify(lastPrompt())).toContain(refusal);
      expect(fakeTelegram.reactions).toEqual([]);
      expect(sentTexts()).toEqual(notDoneLines("change to an Open Loop"));
      expect(await lastRowOf(ownerId)).toMatchObject({ kind: "receipt" });
      expect(await rowsOfKind(ownerId, "reply")).toEqual([]);
    }
  );

  it("sends the lines with the failure notice when the model call fails, and stores them", async () => {
    const userId = 8405;
    const ownerId = await ownerInWarsaw(userId);
    scriptModel([{ callTools: [closeUnknown] }]);
    const release = holdModel(1);
    await telegramWebhook(textUpdate({ fromUserId: userId, text: "close it" }));
    await vi.waitFor(() => expect(fakeModel.doGenerateCalls).toHaveLength(2));
    failModel(10);
    release();
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1), {
      timeout: 20_000,
    });
    await idleInbox(ownerId);

    expect(sentTexts()[0]).toContain(honestFailureText);
    expect(sentTexts()[0]).toContain(
      `\n\n${notDoneLines("change to an Open Loop").join("\n")}`
    );
    expect(await lastRowOf(ownerId)).toMatchObject({ kind: "receipt" });
    expect(receiptPoints()).toHaveLength(1);
    expect(await changeEntriesOf(ownerId)).toEqual([]);
  });

  it("sends the same lines once after a reset before the send", async () => {
    const userId = 8406;
    const ownerId = await ownerInWarsaw(userId);
    scriptModel([{ callTools: [closeUnknown] }]);
    holdModel(1);
    await telegramWebhook(textUpdate({ fromUserId: userId, text: "close it" }));
    await vi.waitFor(() => expect(fakeModel.doGenerateCalls).toHaveLength(2));

    holdModel(Number.POSITIVE_INFINITY);
    scriptModel([{ say: "It stays open." }]);
    await abortAllDurableObjects();
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runTurn()
    );
    await idleInbox(ownerId);

    expect(sentTexts()).toEqual([
      withReceipt("It stays open.", "change to an Open Loop"),
    ]);
    expect(await rowsOfKind(ownerId, "receipt")).toHaveLength(1);
    expect(await changeEntriesOf(ownerId)).toEqual([]);
  });

  it("stores the same lines after a reset that follows the send, and sends nothing again", async () => {
    const userId = 8407;
    const ownerId = await ownerInWarsaw(userId);
    scriptModel([{ callTools: [closeUnknown] }, { say: "It stays open." }]);
    const release = fakeTelegram.holdSends();
    await telegramWebhook(textUpdate({ fromUserId: userId, text: "close it" }));
    const eventId = await vi.waitFor(
      async () => {
        const records = await journalOf(ownerId);
        const started = records.find((record) => record._tag === "SendStarted");
        expect(started).toBeDefined();
        return started?.eventId ?? "";
      },
      { timeout: 20_000 }
    );
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        Journal.pipe(
          Effect.flatMap((journal) =>
            journal.append({
              _tag: "ReplySent",
              eventId,
              channelMessageId: "9001",
            })
          )
        )
      )
    );

    await abortAllDurableObjects();
    release();
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runTurn()
    );
    await idleInbox(ownerId);

    expect(sentTexts()).toEqual([
      withReceipt("It stays open.", "change to an Open Loop"),
    ]);
    const rows = await conversationOf(ownerId);
    expect(rows.slice(-2)).toMatchObject([
      { kind: "reply", content: "It stays open." },
      {
        kind: "receipt",
        content:
          "(Receipt that code added under this message. Not done: close_open_loop.)",
      },
    ]);
    expect(await changeEntriesOf(ownerId)).toEqual([]);
  });
});

const refusedModelText = "All of it is done.";

const stoppedRunLines = [
  reviewStoppedNotice,
  "",
  "Done: 1 new Schedule",
  "Done: 1 change to an Open Loop",
  ...notDoneLines("new Schedule", "new Schedule", "new Schedule"),
].join("\n");

const stoppedRunRows = [
  { kind: "reply", trustLevel: "untrusted", content: reviewStoppedNotice },
  {
    kind: "receipt",
    trustLevel: "owner",
    content:
      "(Receipt that code added under this message. Done: set_schedule, close_open_loop. Not done: set_schedule, set_schedule, set_schedule.)",
  },
];

const startRunToTheRefusalLimit = async (
  userId: number,
  noteId: string,
  callsOfTheStopStep: readonly (typeof createPage)[] = []
) => {
  scriptModel([
    { callTools: [reminderFor("Pay Ana"), closeOf(noteId)] },
    {
      callTools: [
        closeOf(noteId),
        {
          tool: updateNoteToolName,
          input: { noteId, text: seededNoteText },
        },
      ],
    },
    {
      say: refusedModelText,
      callTools: [
        ...callsOfTheStopStep,
        scheduledTaskFor("One"),
        scheduledTaskFor("Two"),
        scheduledTaskFor("Three"),
      ],
    },
  ]);
  const allow = { answer: "allow" } as const;
  const refuse = { answer: "refuse", reason: "You did not ask." } as const;
  scriptReviewer([allow, allow, allow, allow, refuse, refuse, refuse]);
  fakeBurstWait.quietMillis = 400;
  fakeBurstWait.maxWaitMillis = 5000;
  await telegramWebhook(forwardedInvoice(userId));
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      text: "Remind me to pay, close the seeded task, and create a page",
    })
  );
};

describe("the Receipt at the refusal limit", { timeout: 40_000 }, () => {
  it("names each change that ran and each change that did not, under the fixed line and with the Approval buttons", async () => {
    const userId = 8408;
    const ownerId = await ownerInWarsaw(userId);
    const { noteId } = await seedNoteAndReminder(ownerId);
    await env.MCP_HUB.getByName(ownerId).addConnection(
      testMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    );
    const entriesBefore = await changeEntriesOf(ownerId);

    await startRunToTheRefusalLimit(userId, noteId, [createPage]);
    await vi.waitFor(() => expect(sentTexts()).toHaveLength(2), {
      timeout: 20_000,
    });
    await idleInbox(ownerId);

    const entries = await changeEntriesOf(ownerId);
    expect(entries.slice(entriesBefore.length)).toEqual([
      "ScheduleSet",
      "OpenLoopClosed",
    ]);
    expect(sentTexts()[0]).toBe(stoppedRunLines);
    expect(JSON.stringify(fakeTelegram.sent[1]?.body)).toContain("approve:");
    expect(fakeModel.doGenerateCalls).toHaveLength(3);
    const rows = await conversationOf(ownerId);
    expect(rows.slice(-2)).toEqual(stoppedRunRows);
    expect(JSON.stringify(rows)).not.toContain(refusedModelText);
    expect(
      await rowsOf(ownerId, "SELECT state FROM pending_approvals")
    ).toEqual([{ state: "pending" }]);
    expect(receiptPoints()).toHaveLength(5);
  });

  it("stores the same lines after a reset that follows the send", async () => {
    const userId = 8409;
    const ownerId = await ownerInWarsaw(userId);
    const { noteId } = await seedNoteAndReminder(ownerId);
    const release = fakeTelegram.holdSends();

    await startRunToTheRefusalLimit(userId, noteId);
    const eventId = await vi.waitFor(
      async () => {
        const records = await journalOf(ownerId);
        const started = records.find((record) => record._tag === "SendStarted");
        expect(started).toBeDefined();
        return started?.eventId ?? "";
      },
      { timeout: 20_000 }
    );
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        Journal.pipe(
          Effect.flatMap((journal) =>
            journal.append({
              _tag: "ReplySent",
              eventId,
              channelMessageId: "9001",
            })
          )
        )
      )
    );
    await abortAllDurableObjects();
    release();
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runTurn()
    );
    await idleInbox(ownerId);

    expect(sentTexts()).toEqual([stoppedRunLines]);
    const rows = await conversationOf(ownerId);
    expect(rows.slice(-2)).toEqual(stoppedRunRows);
  });
});
