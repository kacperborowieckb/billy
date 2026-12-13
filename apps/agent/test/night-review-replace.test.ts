import { runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { listMemoryChangesToolName } from "../src/night-review/list-memory-changes-tool-name.ts";
import type { MemoryReviewRequest } from "../src/night-review/memory-review-request.ts";
import { Notes } from "../src/notes/notes.ts";
import { maxSearchLimit } from "../src/notes/search-notes-tool.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-receipt-item-tool.ts";
import {
  fakeMemoryReviewModel,
  fakeModel,
  fakeTelegram,
  holdMemoryReview,
  memoryReviewRequestsOf,
  resetFakes,
  scriptMemoryReview,
  scriptModel,
} from "./fakes.ts";
import type { ScriptedMemoryReview } from "./fakes.ts";
import {
  agentOf,
  everyStoreText,
  execute,
  keepNote,
  noteIdOf,
  rowsOf,
  tapApprove,
} from "./forget-test-agent.ts";
import {
  longWait,
  night,
  nightComes,
  says,
  tracesOf,
  turnsEnd,
} from "./nights.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";

const { maxUnaskedChangesPerRun } = defaultBehaviorConfig;

const oldCode = "The door code of the office is 4471";
const newCode = "The door code of the office is 8823 since May";

const idOfText = (request: MemoryReviewRequest, text: string) =>
  request.notes.find((note) => note.text === text)?.id ?? `no ${text}`;

type Pair = readonly [replaced: string, replacing: string];

const replaces = (pairs: readonly Pair[]): ScriptedMemoryReview => ({
  answerTo: (request) =>
    pairs.map(([replaced, replacing]) => ({
      kind: "replace",
      note: idOfText(request, replaced),
      replacedBy: idOfText(request, replacing),
    })),
});

const keepInOrder = async (ownerId: string, texts: readonly string[]) => {
  for (const [index, text] of texts.entries()) {
    const keptAt = new Date(Date.UTC(2026, 10, 1, 8, index)).toISOString();
    // oxlint-disable-next-line no-await-in-loop
    await keepNote(ownerId, text, `seed-${text}`);
    // oxlint-disable-next-line no-await-in-loop
    await execute(ownerId, [
      `UPDATE notes SET captured_at = '${keptAt}', last_checked_at = '${keptAt}' WHERE text = '${text}'`,
    ]);
  }
};

const ownerWithNotes = async (userId: number, texts: readonly string[]) => {
  const ownerId = await ownerInWarsaw(userId);
  await says(userId, "hello");
  await turnsEnd(ownerId);
  await execute(ownerId, [
    "UPDATE night_review_steps SET cursor = json_set(cursor, '$.messages', (SELECT max(sequence) FROM inbox_events)) WHERE step = 'memory'",
  ]);
  await keepInOrder(ownerId, texts);
  return ownerId;
};

const recalledTexts = async (ownerId: string, query: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Notes.pipe(
        Effect.flatMap((notes) => notes.search({ query, limit: 20 })),
        Effect.map((found) => found.map(({ text }) => text).toSorted())
      )
    )
  );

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

const listedChanges = async (userId: number) => {
  await says(userId, "what did you change in your memory?", [
    { callTool: listMemoryChangesToolName, input: {} },
    { say: "This." },
  ]);
  return (
    toolOutputOf(listMemoryChangesToolName) as unknown as {
      readonly changes: readonly { readonly undoItemId: string }[];
    }
  ).changes;
};

const openApprovals = (ownerId: string) =>
  rowsOf<{ pending_approval_id: string; channel_message_id: string }>(
    ownerId,
    "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE state = 'pending' AND channel_message_id IS NOT NULL"
  );

const approves = async (userId: number, ownerId: string) => {
  const approval = await vi.waitFor(async () => {
    const [open] = await openApprovals(ownerId);
    expect(open).toBeDefined();
    return open;
  }, longWait);
  scriptModel([{ say: "Ok." }]);
  await tapApprove(userId, {
    pendingApprovalId: approval?.pending_approval_id ?? "",
    messageId: Number(approval?.channel_message_id),
  });
  await vi.waitFor(
    async () => expect(await openApprovals(ownerId)).toEqual([]),
    longWait
  );
  await turnsEnd(ownerId);
};

const memoryCursor = async (ownerId: string) => {
  const [row] = await rowsOf<{ cursor: string }>(
    ownerId,
    "SELECT cursor FROM night_review_steps WHERE step = 'memory'"
  );
  return row?.cursor ?? "";
};

const readNotesAgain = (ownerId: string) =>
  execute(ownerId, [
    "UPDATE night_review_steps SET cursor = json_remove(cursor, '$.notes') WHERE step = 'memory'",
  ]);

const comparedTexts = (request: MemoryReviewRequest | undefined) =>
  request?.noteComparisons.map(
    ({ note }) => request.notes.find(({ id }) => id === note)?.text
  );

beforeEach(() => {
  resetFakes();
});

describe("a replace of the Night Review", { timeout: 60_000 }, () => {
  it("leaves one current answer in silence, names both Notes in the list, and an undo brings both back for good", async () => {
    const userId = 957_001;
    const ownerId = await ownerWithNotes(userId, [oldCode, newCode]);
    await turnsEnd(ownerId);
    const sent = fakeTelegram.sent.length;
    scriptMemoryReview([replaces([[oldCode, newCode]])]);

    const trace = await night(ownerId);

    const [request] = memoryReviewRequestsOf();
    expect(request?.notes).toContainEqual({
      id: expect.any(String),
      text: oldCode,
      keptAt: "Sunday 2026-11-01, 09:00",
    });
    expect(trace?.step).toMatchObject({
      result: "changed",
      changes: { replace: 1 },
      dropped: 0,
    });
    expect(fakeTelegram.sent).toHaveLength(sent);
    expect(await recalledTexts(ownerId, "door code")).toEqual([newCode]);

    const [change] = await listedChanges(userId);
    const noteIds = [
      await noteIdOf(ownerId, oldCode),
      await noteIdOf(ownerId, newCode),
    ];
    expect(change).toMatchObject({
      change: "A Note was replaced by another Note",
      about: `"${oldCode}"`,
      replacedBy: `"${newCode}"`,
      reason: "The other Note holds everything that is still true in it",
      noteIds,
      undo: "can_be_undone",
    });

    await says(userId, "undo that one", [
      {
        callTool: undoReceiptItemToolName,
        input: { itemId: change?.undoItemId },
      },
      { say: "Tap to undo." },
    ]);
    await approves(userId, ownerId);
    expect(await recalledTexts(ownerId, "door code")).toEqual([
      oldCode,
      newCode,
    ]);

    const again = [
      [oldCode, newCode],
      [newCode, oldCode],
    ] as const;
    scriptMemoryReview([replaces(again)]);
    await readNotesAgain(ownerId);
    const later = await night(ownerId);

    expect(later?.step).toMatchObject({ result: "no_change", dropped: 2 });
    expect(await recalledTexts(ownerId, "door code")).toHaveLength(2);
  });

  it("is dropped for a pair that code did not give, an open Open Loop, and an active Schedule, and the others still run", async () => {
    const userId = 957_002;
    const task = "Buy paint for the fence";
    const laterTask = "Buy green paint for the fence today";
    const reminded = "Boiler service in October";
    const laterReminded = "Boiler service in October at nine";
    const ownerId = await ownerWithNotes(userId, [
      oldCode,
      newCode,
      task,
      laterTask,
      reminded,
      laterReminded,
    ]);
    const remindedId = await noteIdOf(ownerId, reminded);
    await execute(ownerId, [
      `UPDATE notes SET open_loop_kind = 'task', open_loop_state = 'open' WHERE text = '${task}'`,
      `INSERT INTO schedules (schedule_id, owner_id, action, set_by, text, note_id, next_due_at, state, source_event_id, request_key, created_at, changed_at) VALUES ('reminder', '${ownerId}', 'send_text', 'owner', 'Boiler', '${remindedId}', '2199-01-01T02:00:00.000Z', 'active', 'reminder', '', '2026-11-01T08:00:00.000Z', '2026-11-01T08:00:00.000Z')`,
    ]);
    scriptMemoryReview([
      replaces([
        [oldCode, laterReminded],
        [oldCode, oldCode],
        ["no such Note", newCode],
        [task, laterTask],
        [reminded, laterReminded],
        [oldCode, newCode],
      ]),
    ]);

    const trace = await night(ownerId);

    expect(trace?.step).toMatchObject({ changes: { replace: 1 }, dropped: 5 });
    expect(
      await rowsOf(
        ownerId,
        "SELECT text FROM notes WHERE replaced_by_note_id IS NOT NULL"
      )
    ).toEqual([{ text: oldCode }]);
  });

  it("is dropped when a Note changed after the model read it", async () => {
    const userId = 957_003;
    const ownerId = await ownerWithNotes(userId, [oldCode, newCode]);
    const release = holdMemoryReview();
    scriptMemoryReview([replaces([[oldCode, newCode]])]);
    await nightComes(ownerId);
    await vi.waitFor(
      () => expect(fakeMemoryReviewModel.doGenerateCalls).toHaveLength(1),
      longWait
    );
    await execute(ownerId, [
      `UPDATE notes SET text = 'The door is red', last_checked_at = '2026-12-13T10:00:00.000Z' WHERE text = '${newCode}'`,
    ]);

    release();

    const trace = await vi.waitFor(async () => {
      const [found] = await tracesOf(ownerId);
      expect(found).toBeDefined();
      return found;
    }, longWait);
    expect(trace?.step).toMatchObject({ result: "no_change", dropped: 1 });
    expect(await recalledTexts(ownerId, "door")).toHaveLength(2);
  });

  it("never reads or replaces an untrusted Note", async () => {
    const userId = 957_004;
    const outside = "The door code of the office is OUTSIDE";
    const ownerId = await ownerWithNotes(userId, [oldCode, outside, newCode]);
    await execute(ownerId, [
      `UPDATE notes SET trust_level = 'untrusted' WHERE text = '${outside}'`,
    ]);
    scriptMemoryReview([replaces([[outside, newCode]])]);

    const trace = await night(ownerId);

    expect(memoryReviewRequestsOf()[0]?.notes.map(({ text }) => text)).toEqual([
      oldCode,
      newCode,
    ]);
    expect(
      JSON.stringify(fakeMemoryReviewModel.doGenerateCalls[0]?.prompt)
    ).not.toContain("OUTSIDE");
    expect(trace?.step).toMatchObject({ dropped: 1 });
    expect(await recalledTexts(ownerId, "OUTSIDE")).toEqual([outside]);
  });
});

describe("the Notes that a night compares", { timeout: 60_000 }, () => {
  it("start at the oldest Note, in bounded batches, until the backlog ends, and then only new and changed Notes", async () => {
    const userId = 957_010;
    const backlog = Array.from(
      { length: maxSearchLimit * 2 + 5 },
      (_, index) => `Garden plan ${index}`
    );
    const ownerId = await ownerWithNotes(userId, backlog);

    await night(ownerId);
    await night(ownerId);
    await night(ownerId);
    const quiet = await night(ownerId);

    expect(memoryReviewRequestsOf().map(comparedTexts)).toEqual([
      backlog.slice(0, maxSearchLimit),
      backlog.slice(maxSearchLimit, maxSearchLimit * 2),
      backlog.slice(maxSearchLimit * 2),
    ]);
    expect(quiet?.step).toMatchObject({ result: "no_input" });

    await execute(ownerId, [
      "UPDATE notes SET text = 'Garden plan with roses', last_checked_at = '2099-01-01T00:00:00.000Z' WHERE text = 'Garden plan 3'",
    ]);
    await night(ownerId);
    expect(comparedTexts(memoryReviewRequestsOf().at(-1))).toEqual([
      "Garden plan with roses",
    ]);
  });

  it("stay for the next night when a night made its full number of replaces", async () => {
    const userId = 957_011;
    const newest = "Garden plan with roses and a pond";
    const older = Array.from(
      { length: maxUnaskedChangesPerRun + 1 },
      (_, index) => `Garden plan ${index}`
    );
    const ownerId = await ownerWithNotes(userId, [...older, newest]);
    const all = replaces(older.map((text) => [text, newest]));
    scriptMemoryReview([all, all]);

    const first = await night(ownerId);
    expect(first?.step).toMatchObject({
      changes: { replace: maxUnaskedChangesPerRun },
    });
    expect(await recalledTexts(ownerId, "Garden")).toHaveLength(2);

    await night(ownerId);
    expect(await recalledTexts(ownerId, "Garden")).toEqual([newest]);
    const quiet = await night(ownerId);
    expect(quiet?.step).toMatchObject({ result: "no_input" });
  });

  it("need no model call when no Note is similar, and are not read again", async () => {
    const userId = 957_012;
    const ownerId = await ownerWithNotes(userId, [
      "Boiler service",
      "Ana has a dog",
    ]);

    const trace = await night(ownerId);

    expect(trace?.step).toMatchObject({ result: "no_input" });
    expect(fakeMemoryReviewModel.doGenerateCalls).toEqual([]);
    expect(await memoryCursor(ownerId)).toContain(
      await noteIdOf(ownerId, "Ana has a dog")
    );
  });

  it("are passed after 3 failed nights, and a Note that came later waits", async () => {
    const userId = 957_013;
    const ownerId = await ownerWithNotes(userId, [oldCode, newCode]);
    const down = { error: "down" };
    scriptMemoryReview([down, down, down]);
    await night(ownerId);
    const third = "The door code of the garage is 1";
    await keepNote(ownerId, third, "seed-third");
    await night(ownerId);
    await night(ownerId);

    await night(ownerId);

    expect(memoryReviewRequestsOf().at(0)?.noteComparisons).toHaveLength(2);
    const ranges = memoryReviewRequestsOf().map(comparedTexts);
    expect(ranges.slice(-2)).toEqual([[oldCode, newCode], [third]]);
  });

  it("leave no id behind after a Forget of the last one", async () => {
    const userId = 957_014;
    const ownerId = await ownerWithNotes(userId, [oldCode, newCode]);
    scriptMemoryReview([replaces([[oldCode, newCode]])]);
    await night(ownerId);
    const noteIds = [
      await noteIdOf(ownerId, oldCode),
      await noteIdOf(ownerId, newCode),
    ];
    expect(await memoryCursor(ownerId)).toContain(noteIds[1]);

    await says(userId, "Forget the code", [
      {
        callTool: forgetPreviewToolName,
        input: { noteIds: [noteIds[1]], profileEntryIds: [] },
      },
      { say: "Tap Approve to delete it." },
    ]);
    await approves(userId, ownerId);

    const everyText = await everyStoreText(ownerId);
    const stored = everyText.filter((row) =>
      /^(?:receipt_undos|night_review_changes|night_review_steps|notes): /u.test(
        row
      )
    );
    for (const gone of [...noteIds, "4471", "8823"]) {
      expect(stored.join("\n")).not.toContain(gone);
    }
    expect(await night(ownerId)).toMatchObject({
      step: { result: "no_input" },
    });
  });
});
