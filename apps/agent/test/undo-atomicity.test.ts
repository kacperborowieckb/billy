import { abortAllDurableObjects, runInDurableObject } from "cloudflare:test";
import { Schema } from "effect";
import { beforeEach, describe, expect, it } from "vitest";

import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { receiptItemIdOf } from "../src/receipt/change-undos.ts";
import { changesToolName } from "../src/receipt/changes-tool-names.ts";
import { UndoInverseJsonSchema } from "../src/receipt/undo-inverse.ts";
import type { UndoInverse } from "../src/receipt/undo-inverse.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { learnStyleToolName } from "../src/style-writer/learn-style-tool-name.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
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
import { sqlIn } from "./routine-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

interface Seeded {
  readonly ownerId: string;
  readonly noteId: string;
}

interface UndoableCall {
  readonly name: string;
  readonly inverse: UndoInverse["_tag"];
  readonly call: (seeded: Seeded) => ScriptedToolCall;
}

const closeSeededLoop = ({ noteId }: Seeded) => ({
  tool: notesToolName,
  input: { op: "close_loop", noteIds: [noteId], reason: "done" },
});

const undoableCalls: readonly UndoableCall[] = [
  {
    name: "the time zone",
    inverse: "RestoreTimeZone",
    call: () => ({
      tool: settingsToolName,
      input: { op: "time_zone", timeZone: "America/New_York" },
    }),
  },
  {
    name: "a closed Open Loop",
    inverse: "ReopenOpenLoop",
    call: closeSeededLoop,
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
  const { noteId } = await seedNoteAndReminder(ownerId);
  scriptModel([{ say: "Hello." }]);
  await telegramWebhook(textUpdate({ fromUserId: userId, text: "hello" }));
  await idleInbox(ownerId);
  await sqlIn(ownerId, "DELETE FROM receipt_undos");
  return { ownerId, noteId };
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

beforeEach(resetFakes);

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
      { callTools: [{ tool: changesToolName, input: { op: "undo", itemId } }] },
      { say: "Cannot." },
    ]);

    await say(wordsUndoUserId, ownerId, "undo that");

    expectModelSawCallOf(changesToolName);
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
        textUpdate({ fromUserId: userId, text: "change it" })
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
