import { abortAllDurableObjects, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { proactiveMessageBudgetToolName } from "../src/preferences/proactive-message-budget-tool.ts";
import { quietHoursToolName } from "../src/preferences/quiet-hours-tool.ts";
import { setIdentityPresetToolName } from "../src/preferences/set-identity-preset-tool.ts";
import { muteProactiveMessageToolName } from "../src/proactive/mute-proactive-message-tool.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-receipt-item-tool.ts";
import { changeRoutineToolName } from "../src/routine/routine-tool-names.ts";
import { cancelScheduleToolName } from "../src/schedule/cancel-schedule-tool.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { learnStyleToolName } from "../src/style-writer/learn-style-tool-name.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
  fakeModel,
  holdModel,
  resetFakes,
  scriptModel,
  scriptStyleWriter,
} from "./fakes.ts";
import type { ScriptedToolCall } from "./fakes.ts";
import { agentOf } from "./mcp-approval-flow.ts";
import { ownerInWarsaw, seedNoteAndReminder } from "./owner-with-data.ts";
import { routineIdNamed, sqlIn } from "./routine-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

interface Seeded {
  readonly ownerId: string;
  readonly noteId: string;
  readonly scheduleId: string;
  readonly routineId: string;
}

interface UndoableCall {
  readonly name: string;
  readonly inverse: string;
  readonly call: (seeded: Seeded) => ScriptedToolCall;
}

const routineCall = (op: string, values: Record<string, unknown>) => ({
  tool: changeRoutineToolName,
  input: { op, values },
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
    name: "a closed Open Loop",
    inverse: "ReopenOpenLoop",
    call: ({ noteId }) => ({
      tool: closeOpenLoopToolName,
      input: { noteId, reason: "done" },
    }),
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
    name: "a mute",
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
    name: "a style rule of the style writer",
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
] as const;

const storedRecordsOf = (ownerId: string) =>
  Promise.all(
    changedTables.map((table) => sqlIn(ownerId, `SELECT * FROM ${table}`))
  );

const inverseTagsOf = async (ownerId: string) => {
  const rows = await sqlIn<{ inverse: string }>(
    ownerId,
    "SELECT inverse FROM receipt_undos"
  );
  return rows.map(
    ({ inverse }) => (JSON.parse(inverse) as { _tag: string })._tag
  );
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
  await sqlIn(ownerId, "DELETE FROM receipt_undos");
  return {
    ownerId,
    noteId,
    scheduleId,
    routineId: await routineIdNamed(ownerId, "Reading"),
  };
};

const scriptCall = (undoable: UndoableCall, seeded: Seeded) => {
  scriptStyleWriter([
    { changes: [{ action: "add", text: "No emoji", source: "agent" }] },
  ]);
  scriptModel([{ callTools: [undoable.call(seeded)] }, { say: "Done." }]);
};

useFakeClock();

beforeEach(() => {
  resetFakes();
});

describe("the transaction of an undoable change", { timeout: 60_000 }, () => {
  it("puts nothing back when the item cannot be marked as undone", async () => {
    const userId = 9480;
    const seeded = await seededOwner(userId);
    scriptModel([
      {
        callTools: [
          {
            tool: closeOpenLoopToolName,
            input: { noteId: seeded.noteId, reason: "done" },
          },
        ],
      },
      { say: "Closed." },
    ]);
    await telegramWebhook(textUpdate({ fromUserId: userId, text: "close it" }));
    await idleInbox(seeded.ownerId);
    const closed = await storedRecordsOf(seeded.ownerId);
    await runInDurableObject(await agentOf(seeded.ownerId), (_, state) => {
      state.storage.sql.exec(
        "CREATE TRIGGER mark_fail BEFORE UPDATE OF undone_at ON receipt_undos BEGIN SELECT RAISE(ABORT, 'disk full'); END"
      );
    });
    scriptModel([
      {
        callTools: [{ tool: undoReceiptItemToolName, input: { itemId: "u2" } }],
      },
      { say: "Cannot." },
    ]);

    await telegramWebhook(
      textUpdate({ fromUserId: userId, text: "undo that" })
    );
    await idleInbox(seeded.ownerId);

    expect(JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)).toContain(
      `"toolName":"${undoReceiptItemToolName}"`
    );
    expect(await storedRecordsOf(seeded.ownerId)).toEqual(closed);
  });

  describe.each(undoableCalls)("$name", (undoable) => {
    const userId = 9400 + undoableCalls.indexOf(undoable) * 2;

    it("keeps no change when its inverse cannot be stored", async () => {
      const seeded = await seededOwner(userId);
      const before = await storedRecordsOf(seeded.ownerId);
      await runInDurableObject(await agentOf(seeded.ownerId), (_, state) => {
        state.storage.sql.exec(
          "CREATE TRIGGER inverse_fail BEFORE INSERT ON receipt_undos BEGIN SELECT RAISE(ABORT, 'disk full'); END"
        );
      });
      scriptCall(undoable, seeded);

      await telegramWebhook(
        textUpdate({ fromUserId: userId, text: "change it" })
      );
      await idleInbox(seeded.ownerId);

      expect(
        JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)
      ).toContain(`"toolName":"${undoable.call(seeded).tool}"`);

      expect(await storedRecordsOf(seeded.ownerId)).toEqual(before);
      expect(await inverseTagsOf(seeded.ownerId)).toEqual([]);
    });

    it("has the inverse after a reset right after the change", async () => {
      const seeded = await seededOwner(userId + 1);
      const before = await storedRecordsOf(seeded.ownerId);
      const callsBefore = fakeModel.doGenerateCalls.length;
      scriptCall(undoable, seeded);
      holdModel(callsBefore + 1);

      await telegramWebhook(
        textUpdate({ fromUserId: userId + 1, text: "change it" })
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
