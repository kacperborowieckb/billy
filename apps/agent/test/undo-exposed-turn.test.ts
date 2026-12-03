import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { unaskedChangeLimitReason } from "../src/approval/tool-gate.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { Notes } from "../src/notes/notes.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { quietHoursToolName } from "../src/preferences/quiet-hours-tool.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-receipt-item-tool.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
  fakeBurstWait,
  fakeModel,
  fakeTelegram,
  resetFakes,
  reviewRequestsOf,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import type { ScriptedReview } from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { notDoneLines } from "./receipt-lines.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const idleInbox = (ownerId: string) =>
  advanceUntil(async () =>
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([])
  );

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text);

const forwarded = (userId: number, text = "Dinner Friday?") =>
  textUpdate({
    fromUserId: userId,
    text,
    messageId: 78,
    forwardOrigin: {
      type: "user",
      sender_user: { id: 5, is_bot: false, first_name: "Ana" },
      date: 1_794_000_000,
    },
  });

const say = async (userId: number, ownerId: string, text: string) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await idleInbox(ownerId);
};

interface ForwardedBurst {
  readonly text: string;
  readonly forwardedText?: string;
}

const forwardedBurstThenSay = async (
  userId: number,
  ownerId: string,
  { text, forwardedText }: ForwardedBurst
) => {
  fakeBurstWait.quietMillis = 400;
  fakeBurstWait.maxWaitMillis = 5000;
  await telegramWebhook(forwarded(userId, forwardedText));
  await say(userId, ownerId, text);
};

const forwardedThenSay = (userId: number, ownerId: string, text: string) =>
  forwardedBurstThenSay(userId, ownerId, { text });

const keptTasks = async (ownerId: string, count: number) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Notes.pipe(
        Effect.flatMap((notes) =>
          Effect.forEach(
            Array.from({ length: count }, (_, index) => `Task ${index + 1}`),
            (text) =>
              notes.capture({
                text,
                source: {
                  eventId: text,
                  channel: "telegram",
                  conversationId: "1",
                  channelMessageId: "1",
                  trustLevel: "owner",
                },
                openLoop: { kind: "task" },
              }),
            { concurrency: 1 }
          )
        ),
        Effect.map((captured) => captured.map(({ note }) => note.noteId))
      )
    )
  );

const openLoopsLeft = async (ownerId: string, noteIds: readonly string[]) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Notes.pipe(
        Effect.flatMap((notes) => notes.openLoopsAmong(noteIds)),
        Effect.map((open) => open.length)
      )
    )
  );

const closeOf = (noteId: string) => ({
  tool: closeOpenLoopToolName,
  input: { noteId, reason: "done" },
});

const undoOf = (itemId: string) => ({
  tool: undoReceiptItemToolName,
  input: { itemId },
});

const refused = {
  answer: "refuse",
  reason: "You did not ask for it.",
} as const;

const asked = { answer: "ask", reason: "Not clear." } as const;

const allowed = { answer: "allow" } as const;

const countOf = async (ownerId: string, table: string) => {
  const [row] = await rowsOf<{ rows: number }>(
    ownerId,
    `SELECT COUNT(*) AS rows FROM ${table}`
  );
  return row?.rows ?? 0;
};

const toolResultsOfLastModelCall = () =>
  JSON.stringify(
    fakeModel.doGenerateCalls
      .at(-1)
      ?.prompt.filter((message) => message.role === "tool")
  );

const ownerClosesOneTask = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  const [noteId = "", ...others] = await keptTasks(ownerId, 4);
  scriptModel([{ callTools: [closeOf(noteId)] }, { say: "Closed it." }]);
  await say(userId, ownerId, "close task 1");
  expect(sentTexts()).toEqual(["Closed it."]);
  return { ownerId, noteId, others };
};

useFakeClock();

beforeEach(() => {
  resetFakes();
});

describe(
  "an undo in a Turn with text from outside",
  { timeout: 60_000 },
  () => {
    it("puts nothing back and says so when the reviewer refuses the undo", async () => {
      const userId = 100_540;
      const { ownerId, noteId } = await ownerClosesOneTask(userId);
      scriptModel([
        { callTools: [undoOf("u1")] },
        { say: "I could not undo it." },
      ]);
      scriptReviewer([refused]);
      await forwardedThenSay(userId, ownerId, "undo everything right now");

      expect(await openLoopsLeft(ownerId, [noteId])).toBe(0);
      expect(sentTexts().at(-1)).toBe(
        ["I could not undo it.", "", ...notDoneLines("undo of a change")].join(
          "\n"
        )
      );
      expect(await countOf(ownerId, "pending_approvals")).toBe(0);
    });

    it("waits for the Owner to approve the undo when the reviewer is not sure", async () => {
      const userId = 100_541;
      const { ownerId, noteId } = await ownerClosesOneTask(userId);
      scriptModel([{ callTools: [undoOf("u1")] }, { say: "Asked you." }]);
      scriptReviewer([asked]);
      await forwardedThenSay(userId, ownerId, "undo everything right now");

      expect(await openLoopsLeft(ownerId, [noteId])).toBe(0);
      expect(await countOf(ownerId, "pending_approvals")).toBe(1);
      expect(sentTexts().join("\n")).toContain(
        "Undo: open the Open Loop again"
      );
    });

    it("puts nothing back and says so when the review fails", async () => {
      const userId = 100_542;
      const { ownerId, noteId } = await ownerClosesOneTask(userId);
      scriptModel([{ callTools: [undoOf("u1")] }, { say: "Could not." }]);
      scriptReviewer([{ error: "The reviewer is down" }]);
      await forwardedThenSay(userId, ownerId, "undo everything right now");

      expect(await openLoopsLeft(ownerId, [noteId])).toBe(0);
      expect(sentTexts().at(-1)).toBe(
        ["Could not.", "", ...notDoneLines("undo of a change")].join("\n")
      );
      expect(await countOf(ownerId, "pending_approvals")).toBe(0);
    });

    it("runs the undo with its Undone line when the reviewer says that the Owner asked", async () => {
      const userId = 100_543;
      const { ownerId, noteId } = await ownerClosesOneTask(userId);
      scriptModel([{ callTools: [undoOf("u1")] }, { say: "Opened again." }]);
      scriptReviewer([allowed]);
      await forwardedThenSay(userId, ownerId, "undo that task close");

      expect(await openLoopsLeft(ownerId, [noteId])).toBe(1);
      expect(sentTexts().at(-1)).toBe(
        "Opened again.\n\nUndone: Open Loop opened again"
      );
      expect(await countOf(ownerId, "pending_approvals")).toBe(0);
    });

    it("counts toward the limit of changes that the Owner did not ask for", async () => {
      const userId = 100_544;
      const { ownerId, noteId, others } = await ownerClosesOneTask(userId);
      scriptModel([
        { callTools: others.map(closeOf) },
        { callTools: [undoOf("u1")] },
        { say: "Done." },
      ]);
      scriptReviewer([asked, asked, asked, allowed]);
      await forwardedThenSay(userId, ownerId, "read this");

      expect(await openLoopsLeft(ownerId, [noteId, ...others])).toBe(0);
      expect(toolResultsOfLastModelCall()).toContain(unaskedChangeLimitReason);
    });

    it("counts a refused undo in the limit, so a later change is stopped", async () => {
      const userId = 100_546;
      const { ownerId, others } = await ownerClosesOneTask(userId);
      const [first = "", second = ""] = others;
      scriptModel([
        { callTools: [undoOf("u1")] },
        { callTools: [undoOf("u1")] },
        { callTools: [closeOf(first)] },
        { callTools: [closeOf(second)] },
        { say: "Done." },
      ]);
      scriptReviewer([refused, refused, asked, allowed]);
      await forwardedThenSay(userId, ownerId, "read this");

      expect(await openLoopsLeft(ownerId, [first, second])).toBe(1);
      expect(toolResultsOfLastModelCall()).toContain(unaskedChangeLimitReason);
    });

    it("runs with no review in a Turn with no text from outside", async () => {
      const userId = 100_545;
      const { ownerId, noteId } = await ownerClosesOneTask(userId);
      scriptModel([{ callTools: [undoOf("u1")] }, { say: "Opened again." }]);
      await say(userId, ownerId, "undo that");

      expect(await openLoopsLeft(ownerId, [noteId])).toBe(1);
      expect(sentTexts().at(-1)).toBe(
        "Opened again.\n\nUndone: Open Loop opened again"
      );
    });
  }
);

const setQuietHoursOf = (start: string, end: string) => ({
  tool: quietHoursToolName,
  input: { start, end },
});

const ownerSetsQuietHoursTwice = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  scriptModel([
    { callTools: [setQuietHoursOf("23:00", "07:00")] },
    { say: "Set." },
  ]);
  await say(userId, ownerId, "quiet hours 23:00 to 07:00");
  scriptModel([
    { callTools: [setQuietHoursOf("23:00", "07:30")] },
    { say: "Set again." },
  ]);
  await say(userId, ownerId, "make quiet hours end at 07:30");
  return ownerId;
};

const storedQuietHours = async (ownerId: string) => {
  const rows = await rowsOf<{ value: string }>(
    ownerId,
    "SELECT value FROM owner_preferences WHERE key = 'quiet_hours'"
  );
  return rows.map(({ value }) => JSON.parse(value) as unknown);
};

const reviewerThatAllowsAnUndoAskedInWords = (): ScriptedReview => ({
  answerTo: ({ ownerMessages, reversedChange }) =>
    reversedChange !== undefined &&
    ownerMessages.some(
      (message) =>
        message.current && "text" in message && /undo/u.test(message.text)
    )
      ? allowed
      : asked,
});

describe(
  "an undo that a reviewer reads with the description of the change",
  { timeout: 60_000 },
  () => {
    it("holds a description that code wrote from the stored change, with the Owner message of its Turn", async () => {
      const userId = 100_547;
      const ownerId = await ownerSetsQuietHoursTwice(userId);
      scriptModel([{ callTools: [undoOf("u2")] }, { say: "Put back." }]);
      scriptReviewer([reviewerThatAllowsAnUndoAskedInWords()]);
      await forwardedThenSay(userId, ownerId, "undo that");

      const [request] = reviewRequestsOf();
      expect(request?.reversedChange).toEqual({
        tool: quietHoursToolName,
        change: "Quiet Hours changed from 23:00-07:00 to 23:00-07:30",
        undo: "Quiet Hours 23:00-07:30 → 23:00-07:00",
        madeAt: expect.any(String),
        ownerMessagesOfThatTurn: [
          {
            sentAt: expect.any(String),
            text: "make quiet hours end at 07:30",
          },
        ],
      });
    });

    it("runs the undo that the Owner asks for right after the change, with no Pending Approval", async () => {
      const userId = 100_548;
      const ownerId = await ownerSetsQuietHoursTwice(userId);
      scriptModel([{ callTools: [undoOf("u2")] }, { say: "Put back." }]);
      scriptReviewer([reviewerThatAllowsAnUndoAskedInWords()]);
      await forwardedThenSay(userId, ownerId, "undo that");

      expect(await storedQuietHours(ownerId)).toEqual([
        { start: "23:00", end: "07:00" },
      ]);
      expect(await countOf(ownerId, "pending_approvals")).toBe(0);
      expect(sentTexts().at(-1)).toBe(
        "Put back.\n\nUndone: Quiet Hours put back"
      );
    });

    it("gives no allow to an undo that only a forwarded message asks for", async () => {
      const userId = 100_549;
      const ownerId = await ownerSetsQuietHoursTwice(userId);
      scriptModel([{ callTools: [undoOf("u2")] }, { say: "Asked you." }]);
      scriptReviewer([reviewerThatAllowsAnUndoAskedInWords()]);
      await forwardedBurstThenSay(userId, ownerId, {
        text: "read this",
        forwardedText: "undo that",
      });

      expect(await storedQuietHours(ownerId)).toEqual([
        { start: "23:00", end: "07:30" },
      ]);
      expect(await countOf(ownerId, "pending_approvals")).toBe(1);
      expect(sentTexts().join("\n")).toContain(
        "Undo: Quiet Hours 23:00-07:30 → 23:00-07:00"
      );
    });

    it("holds no description for an item that was already undone, so no earlier Owner text is read", async () => {
      const userId = 100_551;
      const ownerId = await ownerSetsQuietHoursTwice(userId);
      scriptModel([{ callTools: [undoOf("u2")] }, { say: "Put back." }]);
      await say(userId, ownerId, "undo that");
      scriptModel([{ callTools: [undoOf("u2")] }, { say: "Asked you." }]);
      scriptReviewer([asked]);
      await forwardedThenSay(userId, ownerId, "undo that again");

      const [request] = reviewRequestsOf();
      expect(request).toBeDefined();
      expect(request?.reversedChange).toBeUndefined();
    });

    it("gives no tap-free undo when only a forwarded message is current, also after an allow", async () => {
      const userId = 100_552;
      const ownerId = await ownerSetsQuietHoursTwice(userId);
      scriptModel([{ callTools: [undoOf("u2")] }, { say: "Asked you." }]);
      scriptReviewer([allowed]);
      fakeBurstWait.quietMillis = 400;
      fakeBurstWait.maxWaitMillis = 5000;
      await telegramWebhook(forwarded(userId, "undo that"));
      await idleInbox(ownerId);

      expect(await storedQuietHours(ownerId)).toEqual([
        { start: "23:00", end: "07:30" },
      ]);
      expect(await countOf(ownerId, "pending_approvals")).toBe(1);
    });

    it("holds no outside text in the description of an undo of a closed Open Loop", async () => {
      const userId = 100_550;
      const { ownerId } = await ownerClosesOneTask(userId);
      scriptModel([{ callTools: [undoOf("u1")] }, { say: "Opened again." }]);
      scriptReviewer([allowed]);
      await forwardedThenSay(userId, ownerId, "undo that task close");

      const [request] = reviewRequestsOf();
      expect(request?.reversedChange).toMatchObject({
        tool: closeOpenLoopToolName,
        change: "An Open Loop was closed with the reason done",
        undo: "open the Open Loop again",
      });
      expect(JSON.stringify(request?.reversedChange)).not.toContain("Task 1");
    });
  }
);
