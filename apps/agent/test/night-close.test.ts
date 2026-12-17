import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { Journal } from "../src/journal/journal.ts";
import { listMemoryChangesToolName } from "../src/night-review/list-memory-changes-tool-name.ts";
import type { MemoryReviewRequest } from "../src/night-review/memory-review-request.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { Notes } from "../src/notes/notes.ts";
import { updateNoteToolName } from "../src/notes/update-note-tool.ts";
import { storeDueScheduleEvents } from "../src/personal-agent/due-schedule-events.ts";
import { changedSincePressNotice } from "../src/personal-agent/undo-press.ts";
import { useFakeClock } from "./fake-clock.ts";
import {
  fakeModel,
  fakeTelegram,
  fakeTelegramMessageIdAt,
  memoryReviewRequestsOf,
  scriptModel,
} from "./fakes.ts";
import {
  agentOf,
  everyStoreText,
  execute,
  rowsOf,
  tapApprove,
  waitForReplies,
} from "./forget-test-agent.ts";
import {
  brief,
  briefEnds,
  fireDue,
  makeDue,
  night,
  ownerWithBrief,
  says,
  startMorning,
} from "./nights-and-briefs.ts";
import { longWait } from "./nights.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import {
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const report = "Send the report";
const gift = "Buy a gift for Ana";
const doneMessage = "I sent the report an hour ago";
const reportLine = `Closed Open Loop, because you said so: "${report}"`;
const anyCloseLine = "because you said so";

const keepsOpenLoop = async (ownerId: string, text: string) => {
  const noteId = await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Notes.pipe(
        Effect.flatMap((notes) =>
          notes.capture({
            text,
            source: {
              eventId: `seed-${text.length}`,
              channel: "telegram",
              conversationId: "1",
              channelMessageId: "1",
              trustLevel: "owner",
            },
            openLoop: {
              kind: "task",
              dueAt: DateTime.makeUnsafe("2099-11-26T08:00:00Z"),
            },
          })
        ),
        Effect.map(({ note }) => note.noteId)
      )
    )
  );
  vi.setSystemTime(Date.now() + 2000);
  return noteId;
};

const openLoopOf = async (ownerId: string, noteId: string) => {
  const [row] = await rowsOf<{
    open_loop_state: string;
    open_loop_closed_reason: string | null;
  }>(
    ownerId,
    `SELECT open_loop_state, open_loop_closed_reason FROM notes WHERE note_id = '${noteId}'`
  );
  return [row?.open_loop_state, row?.open_loop_closed_reason];
};

const isOpen = ["open", null];

const close = (message: string, openLoop = "o1", reason = "done") => ({
  kind: "close",
  openLoop,
  reason,
  message,
});

const requestOf = (): MemoryReviewRequest | undefined =>
  memoryReviewRequestsOf().at(-1);

const lastSent = () => {
  const message = fakeTelegram.sent.at(-1)?.body;
  return {
    text: message?.text,
    buttons: (message?.reply_markup?.inline_keyboard ?? []).flat(),
    messageId: fakeTelegramMessageIdAt(fakeTelegram.sent.length - 1),
  };
};

const reportIsDone = async (userId: number) => {
  const ownerId = await ownerWithBrief(userId);
  const noteId = await keepsOpenLoop(ownerId, report);
  await says(userId, doneMessage);
  return { userId, ownerId, noteId };
};

const reportClosedAtNight = async (userId: number) => {
  const owner = await reportIsDone(userId);
  expect(await night(owner.ownerId, [close("m2")])).toMatchObject({
    changes: { close: 1 },
  });
  return owner;
};

const taps = async (
  { userId, ownerId }: { readonly userId: number; readonly ownerId: string },
  messageId: number,
  data: string | undefined
) => {
  await telegramWebhook(
    pressUpdate({ fromUserId: userId, messageId, data: data ?? "" })
  );
  await briefEnds(ownerId);
  return fakeTelegram.pressAnswers.at(-1)?.text;
};

useFakeClock();

beforeEach(startMorning);

describe("an Open Loop that the Owner finished", { timeout: 60_000 }, () => {
  it("closes at night with its message and reason, and the next Brief has one line with Undo", async () => {
    const owner = await reportClosedAtNight(958_001);
    const { ownerId, noteId } = owner;

    expect(requestOf()?.openLoops).toEqual([
      {
        id: "o1",
        text: report,
        kind: "task",
        due: expect.stringContaining("2099-11-26"),
      },
    ]);
    expect(await openLoopOf(ownerId, noteId)).toEqual(["closed", "done"]);
    expect(
      await rowsOf(
        ownerId,
        "SELECT night_review_changes.kind, note_ids, inbox_events.text FROM night_review_changes JOIN inbox_events ON event_id = message_event_id"
      )
    ).toEqual([
      { kind: "close", note_ids: JSON.stringify([noteId]), text: doneMessage },
    ]);

    const instructions = await brief(ownerId);
    expect(instructions).toContain("Do not write about that yourself");
    expect(instructions).not.toContain(report);
    const { text, buttons, messageId } = lastSent();
    expect(text).toBe(`Good morning.\n\n${reportLine}`);
    expect(buttons).toEqual([
      { text: "Undo", callback_data: expect.stringMatching(/^undo:u\d+$/u) },
    ]);

    await brief(ownerId);
    expect(lastSent().text).toBe("Good morning.");

    await taps(owner, messageId, buttons[0]?.callback_data);
    expect(await openLoopOf(ownerId, noteId)).toEqual(isOpen);
    expect(fakeTelegram.edits.at(-1)?.body.text).toBe(
      `Good morning.\n\nClosed Open Loop, because you said so: "${report}" (undone)`
    );

    await says(958_001, doneMessage);
    expect(await night(ownerId, [close("m1")])).toMatchObject({ dropped: 1 });
    expect(requestOf()?.openLoops).toEqual([]);
    expect(await openLoopOf(ownerId, noteId)).toEqual(isOpen);
  });

  it("keeps the reason dropped, and several closes share one line with a button each", async () => {
    const userId = 958_002;
    const ownerId = await ownerWithBrief(userId);
    const reportId = await keepsOpenLoop(ownerId, report);
    const giftId = await keepsOpenLoop(ownerId, gift);
    await says(userId, "Report is out. No gift for Ana this year");
    await night(ownerId, [close("m2"), close("m2", "o2", "dropped")]);
    expect(await openLoopOf(ownerId, giftId)).toEqual(["closed", "dropped"]);

    await brief(ownerId);
    const { text, buttons, messageId } = lastSent();
    expect(text).toBe(
      `Good morning.\n\nClosed Open Loops, because you said so: "${report}", "${gift}"`
    );
    expect(buttons.map((button) => button.text)).toEqual([
      `Undo: "${report}"`,
      `Undo: "${gift}"`,
    ]);

    await taps({ userId, ownerId }, messageId, buttons[1]?.callback_data);
    expect(fakeTelegram.edits.at(-1)?.body.text).toBe(
      `Good morning.\n\nClosed Open Loops, because you said so: "${report}", "${gift}" (undone)`
    );
    expect(await openLoopOf(ownerId, giftId)).toEqual(isOpen);
    expect(await openLoopOf(ownerId, reportId)).toEqual(["closed", "done"]);
  });

  it('closes from "yes, done" after a question of the Brief', async () => {
    const userId = 958_003;
    const ownerId = await ownerWithBrief(userId);
    const noteId = await keepsOpenLoop(ownerId, report);
    await keepsOpenLoop(ownerId, gift);
    await brief(ownerId, [{ say: "Did you send the report?" }]);
    await says(userId, "yes, done");

    await night(ownerId, [close("m2")]);

    expect(requestOf()?.ownerMessages.at(-1)).toMatchObject({
      text: "yes, done",
      earlierReply: expect.stringContaining("Did you send the report?"),
    });
    expect(await openLoopOf(ownerId, noteId)).toEqual(["closed", "done"]);
  });

  it("gives the model no untrusted question and no untrusted Open Loop", async () => {
    const userId = 958_004;
    const ownerId = await ownerWithBrief(userId);
    const noteId = await keepsOpenLoop(ownerId, report);
    await keepsOpenLoop(ownerId, gift);
    await brief(ownerId, [{ say: "Did you send the report?" }]);
    await execute(ownerId, [
      "UPDATE conversation_messages SET trust_level = 'untrusted' WHERE message LIKE '%Did you send%'",
      `UPDATE notes SET trust_level = 'untrusted' WHERE note_id = '${noteId}'`,
    ]);
    await says(userId, "yes, done");

    await night(ownerId, []);

    expect(JSON.stringify(requestOf())).not.toContain("Did you send");
    expect(requestOf()?.openLoops.map(({ text }) => text)).toEqual([gift]);
  });
});

describe("the line of the closes in the Brief", { timeout: 60_000 }, () => {
  it("stays due after a failed Brief and a refused send, and comes once", async () => {
    const { ownerId } = await reportClosedAtNight(958_010);
    const down = { error: "down" };
    await brief(ownerId, [down, down, down]);
    expect(lastSent().text).not.toContain(anyCloseLine);

    fakeTelegram.answerWith("refuse");
    await brief(ownerId);
    fakeTelegram.answerWith("confirm");

    await brief(ownerId);
    expect(lastSent().text).toBe(`Good morning.\n\n${reportLine}`);
    await brief(ownerId);
    expect(lastSent().text).toBe("Good morning.");
  });

  it("counts as shown when a reset follows the send of the Brief", async () => {
    const { ownerId } = await reportClosedAtNight(958_011);
    const agent = await agentOf(ownerId);
    await makeDue(ownerId, "set_by = 'agent'");
    await runInDurableObject(agent, (instance) =>
      instance.runtime.runPromise(
        Effect.gen(function* sentBeforeReset() {
          yield* storeDueScheduleEvents;
          const journal = yield* Journal;
          const fired = (yield* journal.readOfKind("ScheduleFired")).at(-1);
          const eventId = fired?.record.eventId ?? "";
          yield* journal.append({
            _tag: "ReplyPlanned",
            eventId,
            text: reportLine,
          });
          yield* journal.append({ _tag: "SendStarted", eventId });
          yield* journal.append({
            _tag: "ReplySent",
            eventId,
            channelMessageId: "99",
          });
        })
      )
    );
    await execute(ownerId, [
      "UPDATE night_review_changes SET brief_event_id = (SELECT event_id FROM inbox_events WHERE state = 'pending')",
    ]);
    await fireDue(ownerId);
    await briefEnds(ownerId);

    await brief(ownerId);
    expect(lastSent().text).toBe("Good morning.");
  });

  it("comes also when the model has nothing to say", async () => {
    const { ownerId } = await reportClosedAtNight(958_012);

    await brief(ownerId, [{ say: "" }]);
    expect(lastSent().text).toBe(reportLine);
    await brief(ownerId);
    expect(lastSent().text).toBe("Good morning.");
  });

  it("is absent after a night with no close, and when the Open Loop is open again", async () => {
    const { userId, ownerId, noteId } = await reportIsDone(958_013);
    await night(ownerId, []);
    await brief(ownerId);
    expect(lastSent().text).toBe("Good morning.");

    await says(userId, doneMessage);
    await night(ownerId, [close("m1")]);
    await execute(ownerId, [
      `UPDATE notes SET open_loop_state = 'open', open_loop_closed_reason = NULL WHERE note_id = '${noteId}'`,
    ]);
    await brief(ownerId);
    expect(lastSent().text).toBe("Good morning.");
  });

  it("refuses the undo when the Open Loop changed since", async () => {
    const owner = await reportClosedAtNight(958_014);
    const { userId, ownerId, noteId } = owner;
    await brief(ownerId);
    const { buttons, messageId } = lastSent();
    await says(userId, "the report was for Bo", [
      {
        callTool: updateNoteToolName,
        input: { noteId, text: "Send the report to Bo" },
      },
      { say: "Ok." },
    ]);

    expect(await taps(owner, messageId, buttons[0]?.callback_data)).toBe(
      changedSincePressNotice
    );
    expect(await openLoopOf(ownerId, noteId)).toEqual(["closed", "done"]);
  });
});

describe("a close that code drops", { timeout: 60_000 }, () => {
  it("has no active Brief", async () => {
    const userId = 958_020;
    const ownerId = await ownerInWarsaw(userId);
    const noteId = await keepsOpenLoop(ownerId, report);
    await says(userId, doneMessage);
    await execute(ownerId, [
      "UPDATE schedules SET state = 'cancelled' WHERE set_by = 'agent'",
    ]);

    expect(await night(ownerId, [close("m1")])).toMatchObject({ dropped: 1 });

    expect(requestOf()?.openLoops).toEqual([]);
    expect(await openLoopOf(ownerId, noteId)).toEqual(isOpen);
  });

  it("names a wrong message, a wrong Open Loop, a wrong reason, or an older message", async () => {
    const { userId, ownerId, noteId } = await reportIsDone(958_021);
    const giftId = await keepsOpenLoop(ownerId, gift);
    await says(userId, "The gift is bought");

    expect(
      await night(ownerId, [
        close("m9"),
        close("m2", "o9"),
        close("m2", "o1", "no activity"),
        close("m2", "o2"),
        close("m3", "o2"),
        close("m3", "o2"),
      ])
    ).toMatchObject({ changes: { close: 1 }, dropped: 5 });

    expect(await openLoopOf(ownerId, noteId)).toEqual(isOpen);
    expect(await openLoopOf(ownerId, giftId)).toEqual(["closed", "done"]);
  });

  it("is already closed in the chat", async () => {
    const { userId, ownerId, noteId } = await reportIsDone(958_022);
    await says(userId, "close it", [
      { callTool: closeOpenLoopToolName, input: { noteId, reason: "done" } },
      { say: "Closed." },
    ]);

    expect(await night(ownerId, [close("m2")])).toMatchObject({ dropped: 1 });
    await brief(ownerId);
    expect(lastSent().text).toBe("Good morning.");
  });
});

describe("the stored data of a close", { timeout: 60_000 }, () => {
  it("marks the label in the list when the Note became untrusted", async () => {
    const { userId, ownerId } = await reportClosedAtNight(958_030);
    await execute(ownerId, ["UPDATE notes SET trust_level = 'untrusted'"]);

    await says(userId, "what did you change?", [
      { callTool: listMemoryChangesToolName, input: {} },
      { say: "This." },
    ]);

    const result = JSON.stringify(
      fakeModel.doGenerateCalls.at(-1)?.prompt.at(-1)
    );
    expect(result).toContain("An Open Loop was closed");
    expect(result).toMatch(/untrusted[^}]*Send the report/iu);
  });

  it.each([
    {
      name: "before the Brief",
      isShown: false,
      isThanked: false,
      user: 958_031,
    },
    { name: "after the Brief", isShown: true, isThanked: true, user: 958_032 },
    {
      name: "right after the Brief",
      isShown: true,
      isThanked: false,
      user: 958_033,
    },
  ])(
    "has no id and no text after a Forget $name",
    async ({ isShown, isThanked, user }) => {
      const { userId, ownerId, noteId } = await reportClosedAtNight(user);
      if (isShown) {
        await brief(ownerId);
      }
      if (isThanked) {
        await says(userId, "thanks");
      }
      const sent = fakeTelegram.sent.length;
      scriptModel([
        {
          callTool: forgetPreviewToolName,
          input: { noteIds: [noteId], profileEntryIds: [] },
        },
        { say: "Tap Approve to delete it." },
        { say: "Deleted." },
      ]);
      await telegramWebhook(
        textUpdate({ fromUserId: userId, text: "Forget that task" })
      );
      await waitForReplies(sent + 2);
      const [approval] = await rowsOf<{
        pending_approval_id: string;
        channel_message_id: string;
      }>(
        ownerId,
        "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'forget_plan' AND channel_message_id IS NOT NULL"
      );
      await tapApprove(userId, {
        pendingApprovalId: approval?.pending_approval_id ?? "",
        messageId: Number(approval?.channel_message_id),
      });
      await vi.waitFor(
        async () =>
          expect(await rowsOf(ownerId, "SELECT note_id FROM notes")).toEqual(
            []
          ),
        longWait
      );

      if (isShown && !isThanked) {
        const [briefRows] = await rowsOf<{ total: number }>(
          ownerId,
          "SELECT count(*) AS total FROM journal_entries WHERE event_id IN (SELECT event_id FROM journal_entries WHERE kind = 'ProactiveMessageOutcome')"
        );
        const [tombstone] = await rowsOf<{ record: string }>(
          ownerId,
          "SELECT record FROM journal_entries WHERE kind = 'Forgotten'"
        );
        const counts: { store: string; rows: number }[] = JSON.parse(
          tombstone?.record ?? "{}"
        ).storeCounts;
        expect(
          counts.find(({ store }) => store === "journal_entries")?.rows
        ).toBeGreaterThanOrEqual(briefRows?.total ?? Infinity);
      }
      const stored = await everyStoreText(ownerId);
      expect(
        stored.filter((row) => row.includes(noteId) || row.includes(report))
      ).toEqual([]);
      await brief(ownerId);
      expect(lastSent().text).toBe("Good morning.");
    }
  );
});
