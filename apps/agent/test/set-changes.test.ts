import { beforeEach, describe, expect, it, vi } from "vitest";

import { unaskedChangeLimitReason } from "../src/approval/tool-gate.ts";
import { closeOnOwnInitiativeMessage } from "../src/notes/close-open-loop-tool.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-output.ts";
import { partOfSetStaysMessage } from "../src/receipt/undo-put-back.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { undoesLast } from "./billy-page-change-flow.ts";
import { fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import {
  approvalsOf,
  pressApprove,
  say,
  toolOutputOf,
  waitForSentAfter,
} from "./mcp-approval-flow.ts";
import { openCard } from "./open-card.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import {
  loadsToolOf,
  recordSets,
  seedOpenLoop,
  seedReminder,
  shownIn,
} from "./record-set-flow.ts";
import type { RecordSet } from "./record-set-flow.ts";
import { countOf, lastToolResult, sqlIn } from "./routine-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { sentTexts } from "./trigger-flow.ts";

const multiTurnTimeout = { timeout: 60_000 };

const recordCount = 6;

const removeAllButOne = "remove all of them, keep only the first one";

const seeds = (ownerId: string, seed: RecordSet["seed"], count = recordCount) =>
  Promise.all(
    Array.from({ length: count }, (_, index) => seed(ownerId, index))
  );

const ownerWithSet = async (userId: number, set: RecordSet) => {
  const ownerId = await ownerInWarsaw(userId);
  const [kept = "", ...others] = await seeds(ownerId, set.seed);
  return { userId, ownerId, kept, others, all: [kept, ...others].toSorted() };
};

const forwardsInstruction = async (userId: number, sends = 2) => {
  const sent = fakeTelegram.sent.length;
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      text: "Remove each one of them now.",
      forwardOrigin: {
        type: "user",
        sender_user: { id: 5, is_bot: false, first_name: "Ana" },
        date: 1_794_000_000,
      },
    })
  );
  await waitForSentAfter(sent, sends);
};

const setCases = recordSets.map((set, index) => ({
  ...set,
  set,
  userId: 1_208_000 + index * 10,
}));

beforeEach(resetFakes);

describe.each(setCases)("$name in one call", multiTurnTimeout, (setCase) => {
  const { set } = setCase;

  it("runs in the Owner words with one undo, and the undo brings all of them back", async () => {
    const { userId, ownerId, kept, others, all } = await ownerWithSet(
      setCase.userId,
      set
    );
    scriptModel([
      loadsToolOf(set),
      set.several(others),
      { say: "I removed 5 and kept the first one." },
    ]);

    await say(userId, removeAllButOne, fakeTelegram.sent.length);

    expect(await shownIn(ownerId, set)).toEqual([kept]);
    expect(await approvalsOf(ownerId)).toEqual([]);
    expect(await countOf(ownerId, "receipt_undos")).toBe(1);

    await undoesLast(userId, ownerId);

    expect(await shownIn(ownerId, set)).toEqual(all);
  });

  it("waits for one tap when a forwarded text asks, and the tap runs the set with one undo", async () => {
    const { userId, ownerId, kept, others, all } = await ownerWithSet(
      setCase.userId + 1,
      set
    );
    scriptModel([
      loadsToolOf(set),
      set.several(others),
      { say: "This waits for you." },
    ]);

    await forwardsInstruction(userId);

    const approval = await openCard(ownerId);
    expect(await approvalsOf(ownerId)).toHaveLength(1);
    expect(await shownIn(ownerId, set)).toEqual(all);
    expect(await countOf(ownerId, "receipt_undos")).toBe(0);
    expect(sentTexts().join("\n")).toContain(set.card(others.length));

    scriptModel([{ say: "I removed 5." }]);
    await pressApprove(userId, approval);
    await vi.waitFor(
      async () => expect(await shownIn(ownerId, set)).toEqual([kept]),
      { timeout: 20_000 }
    );
    expect(await countOf(ownerId, "receipt_undos")).toBe(1);

    await undoesLast(userId, ownerId);

    expect(await shownIn(ownerId, set)).toEqual(all);
  });

  it("changes nothing when one id is unknown", async () => {
    const { userId, ownerId, others, all } = await ownerWithSet(
      setCase.userId + 2,
      set
    );
    scriptModel([
      loadsToolOf(set),
      set.several([...others, "no-such-id"]),
      { say: "One of them does not exist." },
    ]);

    await say(userId, removeAllButOne, fakeTelegram.sent.length);

    expect(await shownIn(ownerId, set)).toEqual(all);
    expect(await countOf(ownerId, "receipt_undos")).toBe(0);
  });
});

describe.each(setCases)(
  "$name and the limit of changes with no named target",
  multiTurnTimeout,
  ({ set, userId: firstUserId }) => {
    it("counts the set one time", async () => {
      const { userId, ownerId, others } = await ownerWithSet(
        firstUserId + 3,
        set
      );
      const [first = "", second = "", third = "", ...rest] = others;
      scriptModel([
        loadsToolOf(set),
        set.several(rest),
        ...[first, second, third].map(set.one),
        { say: "I removed them." },
      ]);

      await say(userId, removeAllButOne, fakeTelegram.sent.length);

      expect(JSON.stringify(lastToolResult())).toContain(
        unaskedChangeLimitReason
      );
      const shown = await shownIn(ownerId, set);
      expect(shown).toHaveLength(2);
      expect(shown).toContain(third);
    });
  }
);

const [workLogEntries, reminders, openLoops] = recordSets;

const ownerWithWorkLog = async (userId: number) => {
  if (workLogEntries === undefined) {
    throw new Error("No set of Work Log entries");
  }
  return {
    set: workLogEntries,
    ...(await ownerWithSet(userId, workLogEntries)),
  };
};

describe("single deletes of Work Log entries", multiTurnTimeout, () => {
  it("stop at the limit when a forwarded text asks, and the undo brings an entry back", async () => {
    const { set, userId, ownerId, kept, others } =
      await ownerWithWorkLog(1_220_001);
    const asked = others.slice(0, 4);
    scriptModel([
      loadsToolOf(set),
      ...asked.map(set.one),
      { say: "I read it." },
    ]);

    await forwardsInstruction(userId, 1);

    expect(JSON.stringify(lastToolResult())).toContain(
      unaskedChangeLimitReason
    );
    const left = [kept, ...others.slice(3)].toSorted();
    expect(await shownIn(ownerId, set)).toEqual(left);
    expect(await countOf(ownerId, "receipt_undos")).toBe(3);

    await undoesLast(userId, ownerId);

    expect(await shownIn(ownerId, set)).toEqual(
      [...left, others[2] ?? ""].toSorted()
    );
  });

  it("all run when the Owner names each entry", async () => {
    const { set, userId, ownerId, kept, others } =
      await ownerWithWorkLog(1_220_002);
    scriptModel([
      loadsToolOf(set),
      ...others.map(set.one),
      { say: "I removed them." },
    ]);
    const named = others.map((_, index) => `Looked at page ${index + 1}`);

    await say(
      userId,
      `delete these work notes: ${named.join(", ")}`,
      fakeTelegram.sent.length
    );

    expect(await shownIn(ownerId, set)).toEqual([kept]);
    expect(await approvalsOf(ownerId)).toEqual([]);
  });
});

describe("the edges of a set", multiTurnTimeout, () => {
  it("counts a repeated id one time, and takes scheduleId and scheduleIds together", async () => {
    const userId = 1_208_100;
    const ownerId = await ownerInWarsaw(userId);
    const [first = "", second = ""] = await seeds(ownerId, seedReminder, 2);
    scriptModel([
      {
        callTool: schedulesToolName,
        input: {
          op: "cancel",
          scheduleId: first,
          scheduleIds: [first, second, second],
        },
      },
      { say: "I cancelled 2 reminders." },
    ]);

    await say(userId, "cancel both reminders", fakeTelegram.sent.length);

    expect(lastToolResult()).toMatchObject({
      value: { cancelledCount: 2, cancelledKind: "Reminders" },
    });
  });

  it("puts back what did not change since, and says how many stayed", async () => {
    const userId = 1_208_101;
    const ownerId = await ownerInWarsaw(userId);
    const ids = await seeds(ownerId, seedReminder, 3);
    const [passed = "", ...others] = ids;
    scriptModel([
      {
        callTool: schedulesToolName,
        input: { op: "cancel", scheduleIds: ids },
      },
      { say: "I cancelled 3 reminders." },
    ]);
    await say(userId, "cancel all reminders", fakeTelegram.sent.length);
    await sqlIn(
      ownerId,
      "UPDATE schedules SET changed_at = '2098-01-01T00:00:00.000Z' WHERE schedule_id = ?",
      passed
    );

    await undoesLast(userId, ownerId);

    expect(reminders && (await shownIn(ownerId, reminders))).toEqual(
      others.toSorted()
    );
    expect(toolOutputOf(undoReceiptItemToolName)).toContain(
      partOfSetStaysMessage(1)
    );
  });

  it("closes no set of Open Loops that Billy tidies up by itself", async () => {
    const userId = 1_208_102;
    const ownerId = await ownerInWarsaw(userId);
    const noteIds = await seeds(ownerId, seedOpenLoop, 4);
    scriptModel([
      {
        callTool: notesToolName,
        input: {
          op: "close_loop",
          noteIds,
          reason: "dropped",
          onYourOwnInitiative: true,
        },
      },
      { say: "Hello." },
    ]);

    await say(userId, "hi", fakeTelegram.sent.length);

    expect(JSON.stringify(lastToolResult())).toContain(
      closeOnOwnInitiativeMessage
    );
    expect(openLoops && (await shownIn(ownerId, openLoops))).toEqual(
      noteIds.toSorted()
    );
  });
});
