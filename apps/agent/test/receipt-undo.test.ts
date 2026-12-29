import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

import {
  notesOperationKey,
  notesToolName,
} from "../src/notes/notes-tool-names.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
  changesToolName,
  changesWith,
} from "../src/receipt/changes-tool-names.ts";
import {
  alreadyUndoneMessage,
  changedSinceMessage,
  unknownReceiptItemMessage,
} from "../src/receipt/undo-receipt-item-tool.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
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
  tool: changesToolName,
  input: { op: "undo", itemId },
});

const reminder = {
  tool: schedulesToolName,
  input: {
    op: "set",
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

describe("undo of a Receipt item", { timeout: 60_000 }, () => {
  it("opens a closed Open Loop again with its earlier fields, once", async () => {
    const userId = 8601;
    const ownerId = await ownerInWarsaw(userId);
    const { noteId } = await seedNoteAndReminder(ownerId);
    scriptModel([
      {
        callTools: [
          {
            tool: notesToolName,
            input: { op: "close_loop", noteIds: [noteId], reason: "done" },
          },
        ],
      },
      { say: "Closed it." },
    ]);
    scriptReviewer([refused]);
    await forwardedThenSay(userId, ownerId, "Close the seeded task");
    expect(sentTexts()[0]).toBe(
      'Closed it.\n\nI marked "Seeded task" as done.'
    );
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
    expect(sentTexts().at(-1)).toBe("Opened again.");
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
    ).toEqual([
      [["undo", "undone", "", notesOperationKey("close_loop")], [ownerId]],
    ]);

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
    expect(sentTexts()[0]).toBe(
      'Set.\n\nI set the reminder "Pay Ana" for Thu 09:00.'
    );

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
    expect(sentTexts().at(-1)).toBe("Cancelled.");
    expect(
      await rowsOf(
        ownerId,
        "SELECT state FROM schedules WHERE action != 'night_review' AND state = 'active'"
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
    expect(sentTexts().at(-1)).toBe(
      "Too late.\n\nI could not undo that change."
    );
    scriptModel([{ say: "Nothing left." }]);
    await say(userId, ownerId, { text: "ok" });
    expect(lastPromptText()).not.toContain("u1: Done");
    expect(
      await rowsOf(
        ownerId,
        "SELECT state FROM schedules WHERE action != 'night_review' AND state = 'done'"
      )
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
          {
            tool: notesToolName,
            input: { op: "close_loop", noteIds: [noteId], reason: "done" },
          },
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
        "SELECT state FROM schedules WHERE action != 'night_review' AND state = 'active'"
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
          {
            tool: notesToolName,
            input: { op: "close_loop", noteIds: [noteId], reason: "done" },
          },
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

  it("lists the newest items in the context and names the item of the message that the Owner replies to", async () => {
    const userId = 8605;
    const ownerId = await ownerInWarsaw(userId);
    const { noteId } = await seedNoteAndReminder(ownerId);
    scriptModel([
      {
        callTools: [
          {
            tool: notesToolName,
            input: { op: "close_loop", noteIds: [noteId], reason: "done" },
          },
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
    ).toContain(changesWith("undo"));
    expect(plainContext).toContain("u1: Done: 1 change to an Open Loop");
    expect(plainContext).not.toContain("The message that the Owner replies to");
    expect(repliedContext).toContain(
      "The message that the Owner replies to holds u1."
    );

    scriptModel([{ callTools: [undoOf("u1")] }, { say: "It is open." }]);
    await say(userId, ownerId, { text: "undo that" });
    scriptModel([{ say: "It is already undone." }]);
    await say(userId, ownerId, {
      text: "undo that",
      replyToMessageId: replyId,
    });

    expect(lastPromptText()).toContain(
      "The message that the Owner replies to held changes that can no longer be undone."
    );
  });
});
