import { beforeEach, describe, expect, it, vi } from "vitest";

import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { listMemoryChangesToolName } from "../src/night-review/list-memory-changes-tool-name.ts";
import { memoryChangesPerPage } from "../src/night-review/list-memory-changes-tool.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { undoItemsRule } from "../src/personal-agent/undo-items-section.ts";
import {
  changedSinceMessage,
  undoReceiptItemToolName,
} from "../src/receipt/undo-receipt-item-tool.ts";
import { everyToolSet } from "./every-tool-set.ts";
import {
  fakeMemoryReviewModel,
  fakeModel,
  fakeTelegram,
  memoryReviewRequestsOf,
  resetFakes,
  scriptMemoryReview,
  scriptModel,
} from "./fakes.ts";
import type { ScriptedModelStep } from "./fakes.ts";
import {
  agentOf,
  everyStoreText,
  execute,
  noteIdOf,
  rowsOf,
  tapApprove,
} from "./forget-test-agent.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const longWait = { timeout: 10_000 };

const nothingPending = (ownerId: string) =>
  vi.waitFor(
    async () =>
      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM inbox_events WHERE state = 'pending'"
        )
      ).toEqual([]),
    longWait
  );

interface Owner {
  readonly userId: number;
  readonly ownerId: string;
}

const says = async (
  { userId, ownerId }: Owner,
  text: string,
  steps: readonly ScriptedModelStep[] = [{ say: "Ok." }]
) => {
  const replies = fakeTelegram.sent.length;
  scriptModel(steps);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, messageId: 5000 + replies, text })
  );
  await vi.waitFor(
    () => expect(fakeTelegram.sent.length).toBeGreaterThan(replies),
    longWait
  );
  await nothingPending(ownerId);
};

const nightsOf = (ownerId: string) =>
  rowsOf(
    ownerId,
    "SELECT sequence FROM turn_traces WHERE result LIKE 'night_review%'"
  );

const night = async (ownerId: string, facts: readonly string[]) => {
  const before = await nightsOf(ownerId);
  scriptMemoryReview([
    {
      changes: facts.map((fact) => ({ kind: "save", fact, message: "m1" })),
    },
  ]);
  await vi.waitFor(
    async () =>
      expect(
        await rowsOf(
          ownerId,
          "SELECT schedule_id FROM schedules WHERE action = 'night_review' AND state = 'active'"
        )
      ).toHaveLength(1),
    longWait
  );
  await execute(ownerId, [
    `UPDATE schedules SET next_due_at = '${new Date(Date.now() - 1000).toISOString()}' WHERE action = 'night_review' AND state = 'active'`,
  ]);
  const agent = await agentOf(ownerId);
  await agent.fireDueSchedules();
  await vi.waitFor(
    async () => expect(await nightsOf(ownerId)).toHaveLength(before.length + 1),
    longWait
  );
  await nothingPending(ownerId);
};

const liveThrough = async (
  owner: Owner,
  [facts, ...laterNights]: readonly (readonly string[])[]
): Promise<void> => {
  if (facts === undefined) {
    return;
  }
  await says(owner, `a day with ${facts.join(", ")}`);
  await night(owner.ownerId, facts);
  await liveThrough(owner, laterNights);
};

interface ListedChange {
  readonly undoItemId: string;
  readonly changedAt: string;
  readonly change: string;
  readonly about: string;
  readonly reason: string;
  readonly noteIds: readonly string[];
  readonly undo: string;
}

interface ChangesPage {
  readonly changes: readonly ListedChange[];
  readonly changeCount: number;
  readonly nextOffset: number | null;
}

const toolOutputOf = (toolName: string) => {
  const message = fakeModel.doGenerateCalls.at(-1)?.prompt.at(-1);
  const parts = message?.role === "tool" ? message.content : [];
  const [found] = parts.flatMap((part) =>
    part.type === "tool-result" && part.toolName === toolName
      ? [part.output]
      : []
  );
  return found !== undefined && "value" in found ? found.value : undefined;
};

const listChanges = async (owner: Owner, offset?: number) => {
  await says(owner, "what did you change in your memory?", [
    {
      callTool: listMemoryChangesToolName,
      input: offset === undefined ? {} : { offset },
    },
    { say: "This." },
  ]);
  return toolOutputOf(listMemoryChangesToolName) as unknown as ChangesPage;
};

const newestApproval = async (ownerId: string) => {
  const [approval] = await rowsOf<{
    pending_approval_id: string;
    channel_message_id: string;
  }>(
    ownerId,
    "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE state = 'pending' AND channel_message_id IS NOT NULL"
  );
  return {
    pendingApprovalId: approval?.pending_approval_id ?? "",
    messageId: Number(approval?.channel_message_id),
  };
};

const approves = async ({ userId, ownerId }: Owner) => {
  await vi.waitFor(
    async () =>
      expect(await newestApproval(ownerId)).not.toMatchObject({
        pendingApprovalId: "",
      }),
    longWait
  );
  const approval = await newestApproval(ownerId);
  scriptModel([{ say: "Ok." }]);
  await tapApprove(userId, approval);
  await vi.waitFor(
    async () =>
      expect(await newestApproval(ownerId)).toMatchObject({
        pendingApprovalId: "",
      }),
    longWait
  );
  await nothingPending(ownerId);
};

const undoes = async (owner: Owner, itemId: string) => {
  await says(owner, "undo the one about that", [
    { callTool: undoReceiptItemToolName, input: { itemId } },
    { say: "Tap to undo." },
  ]);
  await approves(owner);
};

const noteTexts = async (ownerId: string) => {
  const notes = await rowsOf<{ text: string }>(
    ownerId,
    "SELECT text FROM notes ORDER BY captured_at"
  );
  return notes.map(({ text }) => text);
};

beforeEach(() => {
  resetFakes();
});

describe("the list of memory changes", { timeout: 60_000 }, () => {
  it("is a tool of the main Conversation only", async () => {
    const toolSets = await everyToolSet();
    const withList = Object.entries(toolSets)
      .filter(([, tools]) => listMemoryChangesToolName in tools)
      .map(([name]) => name);

    expect(withList).toEqual(["ownerMessage", "afterTap", "forwardedMessage"]);
  });

  it("gives the date, the change, the reason, and the undo id, newest first and in pages", async () => {
    const userId = 956_001;
    const ownerId = await ownerInWarsaw(userId);
    const owner = { userId, ownerId };
    expect(await listChanges(owner)).toEqual({
      changes: [],
      changeCount: 0,
      followUpHabits: [],
      nextOffset: null,
    });
    const facts = Array.from(
      { length: memoryChangesPerPage + 2 },
      (_, index) => `Fact ${index}`
    );
    const nights = Array.from({ length: facts.length / 3 }, (_, index) =>
      facts.slice(index * 3, index * 3 + 3)
    );
    await liveThrough(owner, nights);
    const newestFirst = facts.toReversed().map((fact) => `"${fact}"`);

    const first = await listChanges(owner);
    const second = await listChanges(owner, memoryChangesPerPage);

    expect(first.changes.map(({ about }) => about)).toEqual(
      newestFirst.slice(0, memoryChangesPerPage)
    );
    expect(first).toMatchObject({
      changeCount: facts.length,
      nextOffset: memoryChangesPerPage,
    });
    expect(first.changes[0]).toEqual({
      undoItemId: expect.stringMatching(/^u\d+$/u),
      changedAt: expect.stringMatching(
        /^\w+day \d{4}-\d{2}-\d{2}, \d{2}:\d{2}$/u
      ),
      change: "A fact was saved as a new Note",
      about: newestFirst[0],
      reason: "The Owner said it in a message, and Billy had not kept it",
      noteIds: [await noteIdOf(ownerId, facts.at(-1) ?? "")],
      undo: "can_be_undone",
    });
    expect(second.changes.map(({ about }) => about)).toEqual(
      newestFirst.slice(memoryChangesPerPage)
    );
    expect(second.nextOffset).toBeNull();
  });

  it("takes no place in the short list of newest undo items", async () => {
    const userId = 956_002;
    const ownerId = await ownerInWarsaw(userId);
    const owner = { userId, ownerId };
    await says(owner, "keep: buy milk", [
      { callTool: captureNoteToolName, input: { text: "Buy milk" } },
      { say: "Kept." },
    ]);
    await night(ownerId, ["Ana lives in Porto"]);

    await says(owner, "hello");

    const prompt = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
    const [, listed = ""] = prompt.split(
      JSON.stringify(undoItemsRule).slice(1, -1)
    );
    expect(listed.match(/- u\d+: /gu)).toHaveLength(1);
    expect(listed).toContain("1 new Note");
  });
});

describe("the undo of a memory change", { timeout: 60_000 }, () => {
  it("undoes a change of an earlier week with one tap, and no later night saves the fact again", async () => {
    const userId = 956_010;
    const ownerId = await ownerInWarsaw(userId);
    const owner = { userId, ownerId };
    await says(owner, "My dog is Rex");
    await night(ownerId, ["The dog is Rex"]);
    await execute(ownerId, [
      "UPDATE night_review_changes SET recorded_at = '2026-11-20T02:00:00.000Z'",
      "UPDATE receipt_undos SET recorded_at = '2026-11-20T02:00:00.000Z'",
    ]);
    const {
      changes: [change],
    } = await listChanges(owner);
    expect(change).toMatchObject({
      changedAt: "Friday 2026-11-20, 03:00",
      undo: "can_be_undone",
    });

    await undoes(owner, change?.undoItemId ?? "");

    expect(await noteTexts(ownerId)).toEqual([]);
    expect(await listChanges(owner)).toMatchObject({
      changes: [{ ...change, undo: "undone" }],
    });

    await says(owner, "Rex the dog was funny today");
    await night(ownerId, ["the dog is REX"]);
    expect(memoryReviewRequestsOf().at(-1)?.undoneFacts).toEqual([
      "The dog is Rex",
    ]);
    expect(await noteTexts(ownerId)).toEqual([]);

    await execute(ownerId, [
      `UPDATE night_review_steps SET cursor = '{"messages":0}' WHERE step = 'memory'`,
    ]);
    await night(ownerId, ["The Owner has a dog with the name Rex"]);
    expect(memoryReviewRequestsOf().at(-1)?.ownerMessages[0]?.text).toBe(
      "My dog is Rex"
    );
    expect(await noteTexts(ownerId)).toEqual([]);
  });

  it("is refused when the Note changed after the night", async () => {
    const userId = 956_011;
    const ownerId = await ownerInWarsaw(userId);
    const owner = { userId, ownerId };
    await says(owner, "My dog is Rex");
    await night(ownerId, ["The dog is Rex"]);
    await execute(ownerId, [
      "UPDATE notes SET text = 'The dog is Max', last_checked_at = '2026-12-13T10:00:00.000Z'",
    ]);
    const {
      changes: [change],
    } = await listChanges(owner);
    expect(change?.undo).toBe("changed_since");

    await undoes(owner, change?.undoItemId ?? "");

    expect(await noteTexts(ownerId)).toEqual(["The dog is Max"]);
    expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
      changedSinceMessage
    );
  });

  it("of a Note that the chat kept stops the night from saving it again in other words", async () => {
    const userId = 956_012;
    const ownerId = await ownerInWarsaw(userId);
    const owner = { userId, ownerId };
    await says(owner, "My dog is Rex", [
      { callTool: captureNoteToolName, input: { text: "My dog is Rex" } },
      { say: "Kept." },
    ]);
    const [item] = await rowsOf<{ sequence: number }>(
      ownerId,
      "SELECT sequence FROM receipt_undos"
    );
    await undoes(owner, `u${item?.sequence}`);

    await night(ownerId, ["The Owner has a dog with the name Rex"]);

    expect(memoryReviewRequestsOf()[0]?.undoneFacts).toEqual(["My dog is Rex"]);
    expect(await noteTexts(ownerId)).toEqual([]);
  });
});

describe("a Forget and the list of memory changes", { timeout: 60_000 }, () => {
  it("leaves no id and no text of the forgotten fact, also not of an undone save of it", async () => {
    const userId = 956_020;
    const ownerId = await ownerInWarsaw(userId);
    const owner = { userId, ownerId };
    await says(owner, "Falcon costs 40k");
    await night(ownerId, ["Project Falcon costs 40k"]);
    const {
      changes: [undone],
    } = await listChanges(owner);
    await undoes(owner, undone?.undoItemId ?? "");
    await says(owner, "two facts of today");
    await night(ownerId, ["Falcon is a project of Ana", "Ana lives in Porto"]);
    const noteId = await noteIdOf(ownerId, "Falcon is a project of Ana");

    await says(owner, "Forget the project", [
      {
        callTool: forgetPreviewToolName,
        input: { noteIds: [noteId], profileEntryIds: [] },
      },
      { say: "Tap Approve to delete it." },
    ]);
    await approves(owner);

    const { changes, changeCount } = await listChanges(owner);
    expect(changes.map(({ about }) => about)).toEqual(['"Ana lives in Porto"']);
    expect(changeCount).toBe(1);
    const storeRows = await everyStoreText(ownerId);
    const undoRows = storeRows.filter((row) =>
      /^(?:receipt_undos|night_review_changes): /u.test(row)
    );
    expect(undoRows.join("\n")).not.toContain("Falcon");
    expect(undoRows.join("\n")).not.toContain(noteId);
    expect(fakeMemoryReviewModel.doGenerateCalls).toHaveLength(2);
  });
});
