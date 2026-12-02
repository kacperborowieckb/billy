import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
  alreadyUndoneMessage,
  changedSinceMessage,
  undoReceiptItemToolName,
  unknownReceiptItemMessage,
} from "../src/receipt/undo-receipt-item-tool.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
  fakeBurstWait,
  fakeMetrics,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
  scriptReviewer,
  systemTextOf,
} from "./fakes.ts";
import { ownerInWarsaw, seedNoteAndReminder } from "./owner-with-data.ts";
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

const say = async (
  userId: number,
  ownerId: string,
  message: { readonly text: string; readonly replyToMessageId?: number }
) => {
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      text: message.text,
      ...(message.replyToMessageId === undefined
        ? {}
        : { replyToMessageId: message.replyToMessageId }),
    })
  );
  await idleInbox(ownerId);
};

const forwardedThenSay = async (
  userId: number,
  ownerId: string,
  text: string
) => {
  fakeBurstWait.quietMillis = 400;
  fakeBurstWait.maxWaitMillis = 5000;
  await telegramWebhook(forwardedInvoice(userId));
  await say(userId, ownerId, { text });
};

const refused = {
  answer: "refuse",
  reason: "You did not ask for it.",
} as const;

const allowed = { answer: "allow", reason: "The Owner asked." } as const;

const undoOf = (itemId: string) => ({
  tool: undoReceiptItemToolName,
  input: { itemId },
});

const reminder = {
  tool: setScheduleToolName,
  input: {
    action: { _tag: "SendText", text: "Pay Ana" },
    localDueTime: "2099-01-01T09:00",
  },
};

const lastPromptText = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

const undoPoints = () =>
  fakeMetrics.dataPoints.filter(({ blobs }) => blobs?.[0] === "undo");

const undoRowsOf = (ownerId: string) =>
  rowsOf<{
    sequence: number;
    listed: number;
    undone_at: string | null;
    owner_line: string | null;
  }>(
    ownerId,
    "SELECT sequence, listed, undone_at, owner_line FROM receipt_undos ORDER BY sequence"
  );

const firstReplyMessageId = async (ownerId: string) => {
  const [row] = await rowsOf<{ record: string }>(
    ownerId,
    "SELECT record FROM journal_entries WHERE kind = 'ReplySent' ORDER BY sequence LIMIT 1"
  );
  return Number(
    (JSON.parse(row?.record ?? "{}") as { channelMessageId?: string })
      .channelMessageId
  );
};

useFakeClock();

beforeEach(() => {
  resetFakes();
});

describe(
  "undo of a change that the Owner asked for",
  { timeout: 60_000 },
  () => {
    it("opens a closed Open Loop again, lists it in the context, and sends no Receipt line", async () => {
      const userId = 8651;
      const ownerId = await ownerInWarsaw(userId);
      const { noteId } = await seedNoteAndReminder(ownerId);
      scriptModel([
        {
          callTools: [
            { tool: closeOpenLoopToolName, input: { noteId, reason: "done" } },
          ],
        },
        { say: "Closed it." },
      ]);
      await say(userId, ownerId, { text: "close the seeded task" });
      expect(sentTexts()).toEqual(["Closed it."]);

      scriptReviewer([allowed]);

      scriptModel([{ callTools: [undoOf("u1")] }, { say: "Opened again." }]);
      await say(userId, ownerId, { text: "undo that" });

      expect(
        JSON.stringify(fakeModel.doGenerateCalls.at(-2)?.prompt)
      ).toContain("- u1: Done: 1 change to an Open Loop");
      expect(sentTexts().at(-1)).toBe(
        "Opened again.\n\nUndone: Open Loop opened again"
      );
      expect(undoPoints()).toHaveLength(1);
    });

    it("cancels a new Schedule, and refuses the undo after the Schedule fired", async () => {
      const userId = 8652;
      const ownerId = await ownerInWarsaw(userId);
      scriptModel([{ callTools: [reminder] }, { say: "Set." }]);
      await say(userId, ownerId, { text: "remind me to pay Ana" });
      expect(sentTexts()).toEqual(["Set."]);

      scriptReviewer([allowed]);

      scriptModel([{ callTools: [undoOf("u1")] }, { say: "Cancelled." }]);
      await say(userId, ownerId, { text: "undo that" });

      expect(sentTexts().at(-1)).toBe(
        "Cancelled.\n\nUndone: Schedule cancelled"
      );

      scriptModel([{ callTools: [reminder] }, { say: "Set again." }]);
      await say(userId, ownerId, { text: "remind me again" });
      await runInDurableObject(await agentOf(ownerId), (_, state) => {
        state.storage.sql.exec(
          "UPDATE schedules SET state = 'done', changed_at = '2099-01-01T07:00:00.000Z' WHERE state = 'active'"
        );
      });
      scriptReviewer([allowed]);
      scriptModel([{ callTools: [undoOf("u2")] }, { say: "Too late." }]);
      await say(userId, ownerId, { text: "undo that" });

      expect(lastPromptText()).toContain(changedSinceMessage);
      expect(sentTexts().at(-1)).toBe("Too late.");
    });
  }
);

describe("undo of a Receipt item", { timeout: 60_000 }, () => {
  it("opens a closed Open Loop again with its earlier fields, once", async () => {
    const userId = 8601;
    const ownerId = await ownerInWarsaw(userId);
    const { noteId } = await seedNoteAndReminder(ownerId);
    scriptModel([
      {
        callTools: [
          { tool: closeOpenLoopToolName, input: { noteId, reason: "done" } },
        ],
      },
      { say: "Closed it." },
    ]);
    scriptReviewer([refused]);
    await forwardedThenSay(userId, ownerId, "Close the seeded task");
    expect(sentTexts()[0]).toBe("Closed it.\n\nDone: 1 change to an Open Loop");
    expect(await undoRowsOf(ownerId)).toEqual([
      {
        sequence: 1,
        listed: 1,
        undone_at: null,
        owner_line: "Done: 1 change to an Open Loop",
      },
    ]);

    scriptReviewer([allowed]);

    scriptModel([{ callTools: [undoOf("u1")] }, { say: "Opened again." }]);
    await say(userId, ownerId, { text: "undo that" });

    expect(lastPromptText()).toContain("Open Loop opened again");
    expect(sentTexts().at(-1)).toBe(
      "Opened again.\n\nUndone: Open Loop opened again"
    );
    const [note] = await rowsOf<{
      open_loop_state: string;
      open_loop_kind: string;
      open_loop_closed_reason: string | null;
    }>(
      ownerId,
      "SELECT open_loop_state, open_loop_kind, open_loop_closed_reason FROM notes"
    );
    expect(note).toEqual({
      open_loop_state: "open",
      open_loop_kind: "task",
      open_loop_closed_reason: null,
    });
    const [undoneRow] = await undoRowsOf(ownerId);
    expect(undoneRow?.undone_at).not.toBeNull();
    expect(await rowsOf(ownerId, "SELECT 1 FROM pending_approvals")).toEqual(
      []
    );
    expect(
      undoPoints().map(({ blobs, indexes }) => [blobs?.slice(0, 4), indexes])
    ).toEqual([[["undo", "undone", "", closeOpenLoopToolName], [ownerId]]]);

    scriptReviewer([allowed]);

    scriptModel([{ callTools: [undoOf("u1")] }, { say: "It was undone." }]);
    await say(userId, ownerId, { text: "undo that again" });

    expect(lastPromptText()).toContain(alreadyUndoneMessage);
    expect(undoPoints()).toHaveLength(1);
  });

  it("cancels a new Schedule, and refuses an unknown id", async () => {
    const userId = 8602;
    const ownerId = await ownerInWarsaw(userId);
    scriptModel([{ callTools: [reminder] }, { say: "Set." }]);
    scriptReviewer([refused]);
    await forwardedThenSay(userId, ownerId, "remind me");
    expect(sentTexts()[0]).toBe("Set.\n\nDone: 1 new Schedule");

    scriptReviewer([allowed, allowed]);

    scriptModel([
      { callTools: [undoOf("u99")] },
      { callTools: [undoOf("u1")] },
      { say: "Cancelled." },
    ]);
    await say(userId, ownerId, { text: "undo that" });

    expect(JSON.stringify(fakeModel.doGenerateCalls.at(-2)?.prompt)).toContain(
      unknownReceiptItemMessage
    );
    expect(sentTexts().at(-1)).toBe("Cancelled.\n\nUndone: Schedule cancelled");
    expect(
      await rowsOf(
        ownerId,
        "SELECT state FROM schedules WHERE state = 'active'"
      )
    ).toEqual([]);
    expect(undoPoints()).toHaveLength(1);
  });

  it("refuses the undo of a Schedule that fired", async () => {
    const userId = 8603;
    const ownerId = await ownerInWarsaw(userId);
    scriptModel([{ callTools: [reminder] }, { say: "Set." }]);
    scriptReviewer([refused]);
    await forwardedThenSay(userId, ownerId, "remind me");
    await runInDurableObject(await agentOf(ownerId), (_, state) => {
      state.storage.sql.exec(
        "UPDATE schedules SET state = 'done', changed_at = '2099-01-01T07:00:00.000Z'"
      );
    });

    scriptReviewer([allowed]);

    scriptModel([{ callTools: [undoOf("u1")] }, { say: "Too late." }]);
    await say(userId, ownerId, { text: "undo that" });

    expect(lastPromptText()).toContain(changedSinceMessage);
    expect(sentTexts().at(-1)).toBe("Too late.");
    scriptModel([{ say: "Nothing left." }]);
    await say(userId, ownerId, { text: "ok" });
    expect(lastPromptText()).not.toContain("u1: Done");
    expect(
      await rowsOf(ownerId, "SELECT state FROM schedules WHERE state = 'done'")
    ).toHaveLength(1);
    const [undoRow] = await undoRowsOf(ownerId);
    expect(undoRow?.undone_at).toBeNull();
    expect(undoPoints()).toEqual([]);
  });

  it("refuses the undo of an Open Loop that changed after the close", async () => {
    const userId = 8604;
    const ownerId = await ownerInWarsaw(userId);
    const { noteId } = await seedNoteAndReminder(ownerId);
    scriptModel([
      {
        callTools: [
          { tool: closeOpenLoopToolName, input: { noteId, reason: "done" } },
        ],
      },
      { say: "Closed it." },
    ]);
    scriptReviewer([refused]);
    await forwardedThenSay(userId, ownerId, "Close the seeded task");
    await runInDurableObject(await agentOf(ownerId), (_, state) => {
      state.storage.sql.exec(
        "UPDATE notes SET open_loop_closed_reason = 'dropped'"
      );
    });

    scriptReviewer([allowed]);

    scriptModel([{ callTools: [undoOf("u1")] }, { say: "Cannot." }]);
    await say(userId, ownerId, { text: "undo that" });

    expect(lastPromptText()).toContain(changedSinceMessage);
    expect(await rowsOf(ownerId, "SELECT open_loop_state FROM notes")).toEqual([
      { open_loop_state: "closed" },
    ]);
  });

  it("refuses the undo of an active Schedule that changed after it was set", async () => {
    const userId = 8606;
    const ownerId = await ownerInWarsaw(userId);
    scriptModel([{ callTools: [reminder] }, { say: "Set." }]);
    scriptReviewer([refused]);
    await forwardedThenSay(userId, ownerId, "remind me");
    await runInDurableObject(await agentOf(ownerId), (_, state) => {
      state.storage.sql.exec(
        "UPDATE schedules SET changed_at = '2099-01-01T07:00:00.000Z'"
      );
    });

    scriptReviewer([allowed]);

    scriptModel([{ callTools: [undoOf("u1")] }, { say: "Cannot." }]);
    await say(userId, ownerId, { text: "undo that" });

    expect(lastPromptText()).toContain(changedSinceMessage);
    expect(
      await rowsOf(
        ownerId,
        "SELECT state FROM schedules WHERE state = 'active'"
      )
    ).toHaveLength(1);
  });

  it("refuses the undo when the Open Loop was changed again with the same fields", async () => {
    const userId = 8607;
    const ownerId = await ownerInWarsaw(userId);
    const { noteId } = await seedNoteAndReminder(ownerId);
    scriptModel([
      {
        callTools: [
          { tool: closeOpenLoopToolName, input: { noteId, reason: "done" } },
        ],
      },
      { say: "Closed it." },
    ]);
    scriptReviewer([refused]);
    await forwardedThenSay(userId, ownerId, "Close the seeded task");
    await runInDurableObject(await agentOf(ownerId), (_, state) => {
      state.storage.sql.exec(
        "UPDATE notes SET last_checked_at = '2099-01-01T07:00:00.000Z'"
      );
    });

    scriptReviewer([allowed]);

    scriptModel([{ callTools: [undoOf("u1")] }, { say: "Cannot." }]);
    await say(userId, ownerId, { text: "undo that" });

    expect(lastPromptText()).toContain(changedSinceMessage);
    expect(await rowsOf(ownerId, "SELECT open_loop_state FROM notes")).toEqual([
      { open_loop_state: "closed" },
    ]);
  });

  it("refuses a silent end after a failed undo", async () => {
    const userId = 8608;
    const ownerId = await ownerInWarsaw(userId);
    scriptReviewer([allowed, allowed]);
    scriptModel([
      { callTools: [undoOf("u99")] },
      { callTool: "stay_silent", input: {} },
      { say: "I could not undo it." },
    ]);

    await say(userId, ownerId, { text: "undo that" });

    expect(sentTexts()).toEqual(["I could not undo it."]);
  });

  it("tells the model when the replied-to message holds no valid item", async () => {
    const userId = 8609;
    const ownerId = await ownerInWarsaw(userId);
    scriptModel([{ callTools: [reminder] }, { say: "Set." }]);
    scriptReviewer([refused]);
    await forwardedThenSay(userId, ownerId, "remind me");
    const replyId = await firstReplyMessageId(ownerId);
    await runInDurableObject(await agentOf(ownerId), (_, state) => {
      state.storage.sql.exec("UPDATE schedules SET state = 'done'");
    });

    scriptModel([{ say: "It cannot be undone." }]);
    await say(userId, ownerId, {
      text: "undo that",
      replyToMessageId: replyId,
    });

    expect(lastPromptText()).toContain("can no longer be undone");
    expect(lastPromptText()).not.toContain("u1: Done");
  });

  it("cancels a follow-up with a Focus", async () => {
    const userId = 8610;
    const ownerId = await ownerInWarsaw(userId);
    const { noteId } = await seedNoteAndReminder(ownerId);
    scriptModel([
      {
        callTools: [
          {
            tool: setScheduleToolName,
            input: {
              action: { _tag: "RunPrompt", prompt: "PROMPT-OF-THE-MODEL" },
              localDueTime: "2099-01-01T09:00",
              openLoopIds: [noteId],
              focus: "Ask if Anna answered",
            },
          },
        ],
      },
      { say: "Saved." },
    ]);
    await say(userId, ownerId, { text: "Anna's dinner is Friday" });
    expect(sentTexts()[0]).toContain("Follow-up set:");

    scriptReviewer([allowed]);

    scriptModel([{ callTools: [undoOf("u1")] }, { say: "Cancelled." }]);
    await say(userId, ownerId, { text: "undo that" });

    expect(sentTexts().at(-1)).toBe("Cancelled.\n\nUndone: Schedule cancelled");
    expect(
      await rowsOf(
        ownerId,
        "SELECT state FROM schedules WHERE set_by = 'agent'"
      )
    ).toEqual([{ state: "cancelled" }]);
  });

  it("lists the newest items in the context and names the item of the message that the Owner replies to", async () => {
    const userId = 8605;
    const ownerId = await ownerInWarsaw(userId);
    const { noteId } = await seedNoteAndReminder(ownerId);
    scriptModel([
      {
        callTools: [
          { tool: closeOpenLoopToolName, input: { noteId, reason: "done" } },
        ],
      },
      { say: "Closed it." },
    ]);
    scriptReviewer([refused]);
    await forwardedThenSay(userId, ownerId, "Close the seeded task");
    const replyId = await firstReplyMessageId(ownerId);

    scriptModel([{ say: "Which one?" }]);
    await say(userId, ownerId, { text: "thanks" });
    const plainContext = lastPromptText();

    scriptModel([{ say: "Okay." }]);
    await say(userId, ownerId, {
      text: "undo that",
      replyToMessageId: replyId,
    });
    const repliedContext = lastPromptText();

    expect(
      systemTextOf(fakeModel.doGenerateCalls.at(-1)?.prompt ?? [])
    ).toContain(undoReceiptItemToolName);
    expect(plainContext).toContain("u1: Done: 1 change to an Open Loop");
    expect(plainContext).not.toContain("The message that the Owner replies to");
    expect(repliedContext).toContain(
      "The message that the Owner replies to holds u1."
    );
  });
});
