import { abortAllDurableObjects, runInDurableObject } from "cloudflare:test";
import { Schema } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { updateNoteToolName } from "../src/notes/update-note-tool.ts";
import { proactiveMessageBudgetToolName } from "../src/preferences/proactive-message-budget-tool.ts";
import { quietHoursToolName } from "../src/preferences/quiet-hours-tool.ts";
import { setIdentityPresetToolName } from "../src/preferences/set-identity-preset-tool.ts";
import { setTimeZoneToolName } from "../src/preferences/set-time-zone-tool.ts";
import { muteProactiveMessageToolName } from "../src/proactive/mute-proactive-message-tool.ts";
import { updateProfileToolName } from "../src/profile/update-profile-tool.ts";
import { receiptItemIdOf } from "../src/receipt/change-undos.ts";
import { UndoInverseJsonSchema } from "../src/receipt/undo-inverse.ts";
import type { UndoInverse } from "../src/receipt/undo-inverse.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-receipt-item-tool.ts";
import { changeRoutineToolName } from "../src/routine/routine-tool-names.ts";
import { cancelScheduleToolName } from "../src/schedule/cancel-schedule-tool.ts";
import { changeScheduleToolName } from "../src/schedule/change-schedule-tool.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { learnStyleToolName } from "../src/style-writer/learn-style-tool-name.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
  fakeUntappedTools,
  fakeModel,
  fakeTelegram,
  holdModel,
  resetFakes,
  scriptModel,
  scriptStyleWriter,
} from "./fakes.ts";
import type { ScriptedToolCall } from "./fakes.ts";
import { agentOf, press, proposalsOf } from "./mcp-approval-flow.ts";
import { ownerInWarsaw, seedNoteAndReminder } from "./owner-with-data.ts";
import { routineIdNamed, sqlIn } from "./routine-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

interface Seeded {
  readonly ownerId: string;
  readonly noteId: string;
  readonly scheduleId: string;
  readonly routineId: string;
  readonly entryId: string;
}

interface UndoableCall {
  readonly name: string;
  readonly inverse: UndoInverse["_tag"];
  readonly call: (seeded: Seeded) => ScriptedToolCall;
}

const routineCall = (op: string, values: Record<string, unknown>) => ({
  tool: changeRoutineToolName,
  input: { op, values },
});

const closeSeededLoop = ({ noteId }: Seeded) => ({
  tool: closeOpenLoopToolName,
  input: { noteId, reason: "done" },
});

const undoableCalls: readonly UndoableCall[] = [
  {
    name: "a new Schedule",
    inverse: "CancelSchedule",
    call: () => ({
      tool: setScheduleToolName,
      input: {
        action: { _tag: "SendText", text: "Pay Ana" },
        localDueTime: "2099-01-01T09:00",
      },
    }),
  },
  {
    name: "a cancelled Schedule",
    inverse: "RestoreSchedule",
    call: ({ scheduleId }) => ({
      tool: cancelScheduleToolName,
      input: { scheduleId },
    }),
  },
  {
    name: "a Schedule edit",
    inverse: "RestoreScheduleEdit",
    call: ({ scheduleId }) => ({
      tool: changeScheduleToolName,
      input: { scheduleId, localDueTime: "2099-02-01T09:00" },
    }),
  },
  {
    name: "the time zone",
    inverse: "RestoreTimeZone",
    call: () => ({
      tool: setTimeZoneToolName,
      input: { timeZone: "America/New_York" },
    }),
  },
  {
    name: "a Profile fact",
    inverse: "RestoreProfileEntry",
    call: () => ({
      tool: updateProfileToolName,
      input: { action: "add", kind: "fact", text: "I have a dog" },
    }),
  },
  {
    name: "a closed Open Loop",
    inverse: "ReopenOpenLoop",
    call: closeSeededLoop,
  },
  {
    name: "a Note edit",
    inverse: "RestoreNote",
    call: ({ noteId }) => ({
      tool: updateNoteToolName,
      input: { noteId, text: "Paid", openLoop: { kind: "errand" } },
    }),
  },
  {
    name: "a new Note",
    inverse: "RemoveNote",
    call: ({ noteId }) => ({
      tool: captureNoteToolName,
      input: { text: "Buy milk", linkedNoteIds: [noteId] },
    }),
  },
  {
    name: "a Routine log",
    inverse: "RestoreEntries",
    call: ({ routineId }) =>
      routineCall("log", {
        entries: [{ routineId, values: { done: true } }],
      }),
  },
  {
    name: "a corrected entry",
    inverse: "RestoreEntries",
    call: ({ entryId }) =>
      routineCall("correct", { entryId, values: { done: false } }),
  },
  {
    name: "a deleted entry",
    inverse: "RestoreEntries",
    call: ({ entryId }) => routineCall("delete_entry", { entryId }),
  },
  {
    name: "Quiet Hours",
    inverse: "RestorePreference",
    call: () => ({
      tool: quietHoursToolName,
      input: { start: "21:00", end: "08:00" },
    }),
  },
  {
    name: "the Budget",
    inverse: "RestorePreference",
    call: () => ({
      tool: proactiveMessageBudgetToolName,
      input: { sends: 2 },
    }),
  },
  {
    name: "the Identity Preset",
    inverse: "RestorePreference",
    call: () => ({
      tool: setIdentityPresetToolName,
      input: { preset: "sharp" },
    }),
  },
  {
    name: "a Mute",
    inverse: "RestorePreference",
    call: ({ noteId }) => ({
      tool: muteProactiveMessageToolName,
      input: { action: "mute", openLoopIds: [noteId] },
    }),
  },
  {
    name: "a new Routine",
    inverse: "DeleteRoutine",
    call: () => routineCall("set_up", { name: "Run", checkInTime: "07:00" }),
  },
  {
    name: "a changed Routine",
    inverse: "RestoreRoutine",
    call: ({ routineId }) =>
      routineCall("change", { routineId, version: 1, name: "Read more" }),
  },
  {
    name: "a paused Routine",
    inverse: "RestoreRoutine",
    call: ({ routineId }) => routineCall("pause", { routineId, version: 1 }),
  },
  {
    name: "a coaching change",
    inverse: "RestoreCoaching",
    call: () => routineCall("coaching", { level: "light" }),
  },
  {
    name: "a Learned Style Rule",
    inverse: "RestoreStyleRules",
    call: () => ({ tool: learnStyleToolName, input: {} }),
  },
];

const changedTables = [
  "schedules",
  "notes",
  "owner_preferences",
  "routines",
  "profile_entries",
  "note_links",
  "tracker_entries",
  "entry_revisions",
] as const;

const storedRecordsOf = (ownerId: string) =>
  Promise.all(
    changedTables.map((table) => sqlIn(ownerId, `SELECT * FROM ${table}`))
  );

const decodeInverse = Schema.decodeUnknownSync(UndoInverseJsonSchema);

const inverseTagsOf = async (ownerId: string) => {
  const rows = await sqlIn<{ inverse: string }>(
    ownerId,
    "SELECT inverse FROM receipt_undos"
  );
  return rows.map(({ inverse }) => decodeInverse(inverse)._tag);
};

const idleInbox = (ownerId: string) =>
  advanceUntil(async () =>
    expect(
      await sqlIn(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([])
  );

const seededOwner = async (userId: number): Promise<Seeded> => {
  const ownerId = await ownerInWarsaw(userId);
  const { noteId, scheduleId } = await seedNoteAndReminder(ownerId);
  scriptModel([
    {
      callTools: [
        routineCall("set_up", { name: "Reading", checkInTime: "21:00" }),
      ],
    },
    { say: "Set." },
  ]);
  await telegramWebhook(textUpdate({ fromUserId: userId, text: "read daily" }));
  await idleInbox(ownerId);
  const routineId = await routineIdNamed(ownerId, "Reading");
  scriptModel([
    {
      callTools: [
        routineCall("log", {
          entries: [{ routineId, values: { done: true } }],
        }),
      ],
    },
    { say: "Logged." },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: "I read today" })
  );
  await idleInbox(ownerId);
  await sqlIn(ownerId, "DELETE FROM receipt_undos");
  const [entry] = await sqlIn<{ entry_id: string }>(
    ownerId,
    "SELECT entry_id FROM tracker_entries"
  );
  return {
    ownerId,
    noteId,
    scheduleId,
    routineId,
    entryId: entry?.entry_id ?? "",
  };
};

const scriptCall = (undoable: UndoableCall, seeded: Seeded) => {
  scriptStyleWriter([
    { changes: [{ action: "add", text: "No emoji", source: "agent" }] },
  ]);
  scriptModel([{ callTools: [undoable.call(seeded)] }, { say: "Done." }]);
};

const expectModelSawCallOf = (toolName: string) =>
  expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
    `"toolName":"${toolName}"`
  );

const failWritesOf = async (ownerId: string, writeEvent: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) => {
    state.storage.sql.exec(
      `CREATE TRIGGER write_fail BEFORE ${writeEvent} BEGIN SELECT RAISE(ABORT, 'disk full'); END`
    );
  });

const failInverseStore = (ownerId: string) =>
  failWritesOf(ownerId, "INSERT ON receipt_undos");

const failUndoneMark = (ownerId: string) =>
  failWritesOf(ownerId, "UPDATE OF undone_at ON receipt_undos");

const say = async (userId: number, ownerId: string, text: string) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await idleInbox(ownerId);
};

const closedLoopOwner = async (userId: number) => {
  const seeded = await seededOwner(userId);
  scriptModel([{ callTools: [closeSeededLoop(seeded)] }, { say: "Closed." }]);
  await say(userId, seeded.ownerId, "close it");
  const [item] = await sqlIn<{ sequence: number }>(
    seeded.ownerId,
    "SELECT sequence FROM receipt_undos"
  );
  return {
    ownerId: seeded.ownerId,
    itemId: receiptItemIdOf(item?.sequence ?? 0),
    records: await storedRecordsOf(seeded.ownerId),
  };
};

const firstResetCaseUserId = 9400;
const firstStoreFailureUserId = 9440;
const wordsUndoUserId = 9480;
const buttonUndoUserId = 9481;
const proposalTapUserId = 9482;
const unseenButtonMessageId = 1;

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeUntappedTools.add("undo_receipt_item");
  fakeUntappedTools.add("change_routine");
});

describe("the transaction of an undoable change", { timeout: 60_000 }, () => {
  it("keeps no change of a tapped Proposal action when its inverse cannot be stored", async () => {
    const seeded = await seededOwner(proposalTapUserId);
    scriptModel([
      {
        callTool: makeProposalToolName,
        input: {
          choices: [{ name: "Close", actions: [closeSeededLoop(seeded)] }],
        },
      },
      { say: "Here is my offer." },
    ]);
    await say(proposalTapUserId, seeded.ownerId, "what should I change?");
    const proposals = await proposalsOf(seeded.ownerId);
    const proposal = proposals.at(-1);
    const choose = fakeTelegram.sent
      .flatMap(({ body }) => body.reply_markup?.inline_keyboard ?? [])
      .flat()
      .flatMap((button) =>
        "callback_data" in button &&
        button.callback_data?.endsWith(proposal?.pending_approval_id ?? "")
          ? [button.callback_data]
          : []
      )
      .at(0);
    const before = await storedRecordsOf(seeded.ownerId);
    await failInverseStore(seeded.ownerId);

    await press(
      proposalTapUserId,
      choose ?? "",
      Number(proposal?.channel_message_id)
    );
    await idleInbox(seeded.ownerId);

    expect(
      await sqlIn(seeded.ownerId, "SELECT state FROM proposal_action_runs")
    ).toEqual([{ state: "failed" }]);
    expect(await storedRecordsOf(seeded.ownerId)).toEqual(before);
  });

  it("puts nothing back when an undo in words cannot mark the item", async () => {
    const { ownerId, itemId, records } = await closedLoopOwner(wordsUndoUserId);
    await failUndoneMark(ownerId);
    scriptModel([
      { callTools: [{ tool: undoReceiptItemToolName, input: { itemId } }] },
      { say: "Cannot." },
    ]);

    await say(wordsUndoUserId, ownerId, "undo that");

    expectModelSawCallOf(undoReceiptItemToolName);
    expect(await storedRecordsOf(ownerId)).toEqual(records);
  });

  it("puts nothing back when the Undo button cannot mark the item", async () => {
    const { ownerId, itemId, records } =
      await closedLoopOwner(buttonUndoUserId);
    await failUndoneMark(ownerId);

    await press(buttonUndoUserId, `undo:${itemId}`, unseenButtonMessageId);
    await idleInbox(ownerId);

    expect(fakeTelegram.pressAnswers.at(-1)?.text).toBe(
      "I could not undo it. Tap again to retry."
    );
    expect(await storedRecordsOf(ownerId)).toEqual(records);
  });

  describe.each(undoableCalls)("$name", (undoable) => {
    const caseIndex = undoableCalls.indexOf(undoable);

    it("keeps no change when its inverse cannot be stored", async () => {
      const userId = firstStoreFailureUserId + caseIndex;
      const seeded = await seededOwner(userId);
      const before = await storedRecordsOf(seeded.ownerId);
      await failInverseStore(seeded.ownerId);
      scriptCall(undoable, seeded);

      await say(userId, seeded.ownerId, "change it");

      expectModelSawCallOf(undoable.call(seeded).tool);
      expect(await storedRecordsOf(seeded.ownerId)).toEqual(before);
      expect(await inverseTagsOf(seeded.ownerId)).toEqual([]);
    });

    it("has the inverse after a reset right after the change", async () => {
      const userId = firstResetCaseUserId + caseIndex;
      const seeded = await seededOwner(userId);
      const before = await storedRecordsOf(seeded.ownerId);
      const callsBefore = fakeModel.doGenerateCalls.length;
      scriptCall(undoable, seeded);
      holdModel(callsBefore + 1);

      await telegramWebhook(
        textUpdate({ fromUserId: userId, text: "change it: I have a dog" })
      );
      await advanceUntil(() =>
        expect(fakeModel.doGenerateCalls).toHaveLength(callsBefore + 2)
      );
      await abortAllDurableObjects();

      expect(await storedRecordsOf(seeded.ownerId)).not.toEqual(before);
      expect(await inverseTagsOf(seeded.ownerId)).toEqual([undoable.inverse]);
    });
  });
});
