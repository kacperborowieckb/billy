import { beforeEach, describe, expect, it } from "vitest";

import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import {
  changedSinceMessage,
  undoReceiptItemToolName,
} from "../src/receipt/undo-receipt-item-tool.ts";
import { changeRoutineToolName } from "../src/routine/routine-tool-names.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
  fakeUntappedTools,
  fakeBurstWait,
  fakeModel,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import type { ScriptedToolCall } from "./fakes.ts";
import { press, proposalsOf } from "./mcp-approval-flow.ts";
import { ownerInWarsaw, seedNoteAndReminder } from "./owner-with-data.ts";
import { lastSentText, routineIdNamed, sqlIn } from "./routine-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const idle = (ownerId: string) =>
  advanceUntil(async () =>
    expect(
      await sqlIn(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([])
  );

const say = async (userId: number, ownerId: string, text: string) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await idle(ownerId);
};

const run = async (
  userId: number,
  ownerId: string,
  ...calls: ScriptedToolCall[]
) => {
  scriptModel([{ callTools: calls }, { say: "Done." }]);
  await say(userId, ownerId, "do it");
};

const undoLast = async (userId: number, ownerId: string) => {
  const [item] = await sqlIn<{ sequence: number }>(
    ownerId,
    "SELECT sequence FROM receipt_undos WHERE listed = 1 AND undone_at IS NULL ORDER BY sequence DESC"
  );
  scriptModel([
    {
      callTools: [
        {
          tool: undoReceiptItemToolName,
          input: { itemId: `u${item?.sequence}` },
        },
      ],
    },
    { say: "Ok." },
  ]);
  await say(userId, ownerId, "undo that");
};

const routineCall = (op: string, values: Record<string, unknown>) => ({
  tool: changeRoutineToolName,
  input: { op, values },
});

const recordsOf = (ownerId: string) =>
  Promise.all(
    ["tracker_entries", "entry_revisions", "notes", "note_links"].map((table) =>
      sqlIn(ownerId, `SELECT * FROM ${table}`)
    )
  );

const entryIdOf = async (ownerId: string) => {
  const [entry] = await sqlIn<{ entry_id: string }>(
    ownerId,
    "SELECT entry_id FROM tracker_entries"
  );
  return entry?.entry_id ?? "";
};

const ownerWithRoutine = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  await run(
    userId,
    ownerId,
    routineCall("set_up", { name: "Reading", checkInTime: "21:00" })
  );
  const routineId = await routineIdNamed(ownerId, "Reading");
  const log = routineCall("log", {
    entries: [{ routineId, values: { done: true } }],
  });
  return { ownerId, routineId, log };
};

const expectRefused = () =>
  expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
    changedSinceMessage
  );

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeUntappedTools.add("undo_receipt_item");
});

describe(
  "undo of a new Note and of Routine entries",
  { timeout: 60_000 },
  () => {
    it("removes a new Note with its links and Open Loop", async () => {
      const userId = 9800;
      const ownerId = await ownerInWarsaw(userId);
      const { noteId } = await seedNoteAndReminder(ownerId);
      const before = await recordsOf(ownerId);
      await run(userId, ownerId, {
        tool: captureNoteToolName,
        input: {
          text: "Buy milk",
          linkedNoteIds: [noteId],
          openLoop: { kind: "errand" },
        },
      });

      await undoLast(userId, ownerId);

      expect(await recordsOf(ownerId)).toEqual(before);
      expect(lastSentText()).toBe('Ok.\n\nUndone: Note removed: "Buy milk"');
    });

    it("keeps a new Note that a Reminder is about now", async () => {
      const userId = 9801;
      const ownerId = await ownerInWarsaw(userId);
      await run(userId, ownerId, {
        tool: captureNoteToolName,
        input: { text: "Call the insurer" },
      });
      const [note] = await sqlIn<{ note_id: string }>(
        ownerId,
        "SELECT note_id FROM notes"
      );
      const [item] = await sqlIn<{ sequence: number }>(
        ownerId,
        "SELECT sequence FROM receipt_undos ORDER BY sequence DESC"
      );
      await run(userId, ownerId, {
        tool: setScheduleToolName,
        input: {
          action: { _tag: "SendText", text: "Call" },
          localDueTime: "2099-01-01T09:00",
          noteId: note?.note_id,
        },
      });
      scriptModel([
        {
          callTools: [
            {
              tool: undoReceiptItemToolName,
              input: { itemId: `u${item?.sequence}` },
            },
          ],
        },
        { say: "I cannot." },
      ]);

      await say(userId, ownerId, "forget that Note again");

      expectRefused();
      expect(await sqlIn(ownerId, "SELECT note_id FROM notes")).toHaveLength(1);
    });

    it("links a Note in an untrusted Turn with a Receipt line and no Approval", async () => {
      const userId = 9802;
      const ownerId = await ownerInWarsaw(userId);
      const { noteId } = await seedNoteAndReminder(ownerId);
      fakeBurstWait.quietMillis = 400;
      fakeBurstWait.maxWaitMillis = 5000;
      scriptReviewer([{ answer: "ask", reason: "Not clear." }]);
      scriptModel([
        {
          callTools: [
            {
              tool: captureNoteToolName,
              input: { text: "Dinner", linkedNoteIds: [noteId], message: 2 },
            },
          ],
        },
        { say: "Kept." },
      ]);
      await telegramWebhook(
        textUpdate({
          fromUserId: userId,
          text: "Dinner moved to Friday",
          messageId: 78,
          forwardOrigin: {
            type: "user",
            sender_user: { id: 5, is_bot: false, first_name: "Ana" },
            date: 1_794_000_000,
          },
        })
      );

      await say(userId, ownerId, "keep this");

      expect(lastSentText()).toBe('Kept.\n\nDone: Note "Dinner"');
      expect(await sqlIn(ownerId, "SELECT 1 FROM pending_approvals")).toEqual(
        []
      );
      expect(await sqlIn(ownerId, "SELECT 1 FROM note_links")).toHaveLength(1);
    });

    it("removes logged entries, restores a correction, and puts back a deleted entry", async () => {
      fakeUntappedTools.add("change_routine");
      const userId = 9803;
      const { ownerId, log } = await ownerWithRoutine(userId);
      const empty = await recordsOf(ownerId);
      await run(userId, ownerId, log);
      const logged = await recordsOf(ownerId);
      const entryId = await entryIdOf(ownerId);
      await run(
        userId,
        ownerId,
        routineCall("correct", { entryId, values: { done: false } })
      );

      await undoLast(userId, ownerId);
      expect(await recordsOf(ownerId)).toEqual(logged);
      expect(lastSentText()).toBe(
        'Ok.\n\nUndone: Correction removed: log in "Reading"'
      );

      await run(userId, ownerId, routineCall("delete_entry", { entryId }));
      await undoLast(userId, ownerId);
      expect(await recordsOf(ownerId)).toEqual(logged);

      await undoLast(userId, ownerId);
      expect(await recordsOf(ownerId)).toEqual(empty);
      expect(lastSentText()).toBe(
        'Ok.\n\nUndone: Log removed: log in "Reading"'
      );
    });

    it("keeps a logged entry that was corrected after the log", async () => {
      fakeUntappedTools.add("change_routine");
      const userId = 9804;
      const { ownerId, log } = await ownerWithRoutine(userId);
      await run(userId, ownerId, log);
      const [item] = await sqlIn<{ sequence: number }>(
        ownerId,
        "SELECT sequence FROM receipt_undos ORDER BY sequence DESC"
      );
      await run(
        userId,
        ownerId,
        routineCall("correct", {
          entryId: await entryIdOf(ownerId),
          values: { done: false },
        })
      );
      const corrected = await recordsOf(ownerId);
      scriptModel([
        {
          callTools: [
            {
              tool: undoReceiptItemToolName,
              input: { itemId: `u${item?.sequence}` },
            },
          ],
        },
        { say: "I cannot." },
      ]);

      await say(userId, ownerId, "undo the log");

      expectRefused();
      expect(await recordsOf(ownerId)).toEqual(corrected);
    });

    it("makes a log that a tap confirmed a draft again", async () => {
      const userId = 9805;
      const { ownerId, log } = await ownerWithRoutine(userId);
      await run(userId, ownerId, log);
      await sqlIn(
        ownerId,
        "UPDATE tracker_entries SET record_state = 'draft', trust_level = 'untrusted'"
      );
      const draft = await recordsOf(ownerId);
      scriptModel([
        {
          callTool: makeProposalToolName,
          input: {
            choices: [
              {
                name: "Log this",
                actions: [
                  routineCall("confirm", {
                    entryIds: [await entryIdOf(ownerId)],
                  }),
                ],
              },
            ],
          },
        },
        { say: "Log this?" },
      ]);
      await say(userId, ownerId, "offer it");
      const proposals = await proposalsOf(ownerId);
      const proposal = proposals.at(-1);
      scriptModel([{ say: "Logged." }]);
      await press(
        userId,
        `choose0:${proposal?.pending_approval_id}`,
        Number(proposal?.channel_message_id)
      );
      await idle(ownerId);
      expect(
        await sqlIn(ownerId, "SELECT record_state FROM tracker_entries")
      ).toEqual([{ record_state: "confirmed" }]);

      scriptReviewer([{ answer: "allow" }]);

      await undoLast(userId, ownerId);

      expect(await recordsOf(ownerId)).toEqual(draft);
      expect(lastSentText()).toBe(
        'Ok.\n\nUndone: Log back to draft: log in "Reading"'
      );
    });
  }
);
