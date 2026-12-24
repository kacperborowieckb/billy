import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { untrustedContentOpening } from "../src/notes/note.ts";
import { codeStatusOpening } from "../src/personal-agent/approval-status-row.ts";
import { undoReceiptItemToolName } from "../src/receipt/undo-receipt-item-tool.ts";
import { changeRoutineToolName } from "../src/routine/routine-tool-names.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import {
  fakeUntappedTools,
  fakeModel,
  fakeTelegram,
  fakeWebSearch,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import { press, proposalsOf, say } from "./mcp-approval-flow.ts";
import {
  callRoutineTool,
  countOf,
  fireCheckIn,
  lastSentText,
  lastToolResult,
  localClockMinutesAgo,
  longWait,
  ownerInWarsaw,
  routineIdNamed,
  setUpRoutine,
  sqlIn,
  tapChoice,
} from "./routine-flow.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const multiTurnTimeout = { timeout: 30_000 };

const forwardedFromAna = {
  type: "hidden_user",
  sender_user_name: "Ana Kowal",
} as const;

const forward = async (userId: number, text: string, steps: unknown[]) => {
  const sentBefore = fakeTelegram.sent.length;
  scriptModel(steps as Parameters<typeof scriptModel>[0]);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text, forwardOrigin: forwardedFromAna })
  );
  await vi.waitFor(
    () => expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore),
    longWait
  );
};

const withUntrustedHistory = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  await forward(userId, "Ana's plan: train hard every day", [
    {
      callTool: captureNoteToolName,
      input: { text: "Ana's plan: train hard every day" },
    },
    { say: "Kept Ana's plan." },
  ]);
  return ownerId;
};

const pendingRoutineApprovals = (ownerId: string) =>
  sqlIn<{ owner_summary: string | null; state: string }>(
    ownerId,
    "SELECT owner_summary, state FROM pending_approvals WHERE tool_name = ?",
    changeRoutineToolName
  );

const entryStatesOf = (ownerId: string) =>
  sqlIn<{ values: string; record_state: string; trust_level: string }>(
    ownerId,
    'SELECT "values", record_state, trust_level FROM tracker_entries ORDER BY created_at'
  );

const gym = { name: "Gym", checkInTime: "21:00" };

const pinned = (name: string, exercise: string) => ({
  name,
  query: {
    aggregate: "best",
    field: "weight",
    where: [{ field: "exercise", op: "=", value: exercise }],
  },
});

const run = {
  name: "Run",
  checkInTime: "07:00",
  fields: [{ key: "distance", type: "number", unit: "km" }],
};

const markedRun = `${untrustedContentOpening}\nRun`;

const sentTextsFrom = (from: number) =>
  fakeTelegram.sent.slice(from).map(({ body }) => body.text);

const storedMessagesOf = async (ownerId: string) => {
  const rows = await sqlIn<{ message: string }>(
    ownerId,
    "SELECT message FROM conversation_messages ORDER BY sequence"
  );
  return rows.map(({ message }) => message);
};

const logIn = (
  userId: number,
  text: string,
  entry: { readonly routineId: string; readonly values: object }
) =>
  callRoutineTool(userId, text, {
    op: "log",
    values: { entries: [entry] },
  });

beforeEach(() => {
  resetFakes();
  fakeUntappedTools.add("undo_receipt_item");
});

describe(
  "the Owner's own words after untrusted history",
  multiTurnTimeout,
  () => {
    it("sets up a Routine at once with a Receipt line and no card, and an undo in words removes it", async () => {
      const userId = 6451;
      const ownerId = await withUntrustedHistory(userId);

      await callRoutineTool(userId, "help me read 20 minutes a day", {
        op: "set_up",
        values: { name: "Read 20 minutes", checkInTime: "21:00" },
      });

      expect(lastSentText()).toContain(
        "Routine set: Read 20 minutes, check-in daily at 21:00"
      );
      expect(await countOf(ownerId, "routines")).toBe(1);
      expect(await pendingRoutineApprovals(ownerId)).toEqual([]);
      expect(await sqlIn(ownerId, "SELECT trust_level FROM routines")).toEqual([
        { trust_level: "owner" },
      ]);

      const [undo] = await sqlIn<{ sequence: number }>(
        ownerId,
        "SELECT sequence FROM receipt_undos WHERE listed = 1 ORDER BY sequence DESC LIMIT 1"
      );
      scriptReviewer([{ answer: "allow" }]);
      scriptModel([
        {
          callTool: undoReceiptItemToolName,
          input: { itemId: `u${undo?.sequence ?? 0}` },
        },
        { say: "Removed." },
      ]);
      await say(userId, "undo", fakeTelegram.sent.length);

      const undoTurnContext = JSON.stringify(
        fakeModel.doGenerateCalls.at(-2)?.prompt ?? []
      );
      expect(undoTurnContext).toContain(
        "Routine set: Read 20 minutes, check-in daily at 21:00"
      );
      expect(lastSentText()).toContain("Undone: Routine removed");
      expect(await countOf(ownerId, "routines")).toBe(0);
    });

    it("logs confirmed entries for values in the Owner's words, and a draft for a value that is not in them", async () => {
      const userId = 6453;
      const ownerId = await withUntrustedHistory(userId);
      await setUpRoutine(userId, gym);
      await setUpRoutine(userId, run);
      const gymId = await routineIdNamed(ownerId, "Gym");
      const runId = await routineIdNamed(ownerId, "Run");

      await logIn(userId, "did gym today", { routineId: gymId, values: {} });
      await logIn(userId, "ran 5k", {
        routineId: runId,
        values: { distance: "5 km" },
      });
      await logIn(userId, "went for a run", {
        routineId: runId,
        values: { distance: 10 },
      });
      await logIn(userId, "gym was fun", { routineId: gymId, values: {} });

      expect(await entryStatesOf(ownerId)).toEqual([
        {
          values: '{"done":true}',
          record_state: "confirmed",
          trust_level: "owner",
        },
        {
          values: '{"done":true,"distance":{"amount":5,"unit":"km"}}',
          record_state: "confirmed",
          trust_level: "owner",
        },
        {
          values: '{"done":true,"distance":{"amount":10,"unit":"km"}}',
          record_state: "draft",
          trust_level: "untrusted",
        },
        {
          values: '{"done":true}',
          record_state: "draft",
          trust_level: "untrusted",
        },
      ]);
    });

    it("corrects at once when the new value is in the Owner's words, and asks with a card when it is not", async () => {
      const userId = 6455;
      const ownerId = await withUntrustedHistory(userId);
      await setUpRoutine(userId, run);
      const runId = await routineIdNamed(ownerId, "Run");
      await logIn(userId, "ran 8 km", {
        routineId: runId,
        values: { distance: 8 },
      });
      const [entry] = await sqlIn<{ entry_id: string }>(
        ownerId,
        "SELECT entry_id FROM tracker_entries"
      );
      const entryId = entry?.entry_id ?? "";

      await callRoutineTool(userId, "it was 8.5", {
        op: "correct",
        values: { entryId, values: { distance: 8.5 } },
      });
      await callRoutineTool(userId, "fix the run", {
        op: "correct",
        values: { entryId, values: { distance: 12 } },
      });

      expect(await entryStatesOf(ownerId)).toEqual([
        {
          values: '{"done":true,"distance":{"amount":8.5,"unit":"km"}}',
          record_state: "confirmed",
          trust_level: "owner",
        },
      ]);
      expect(await pendingRoutineApprovals(ownerId)).toMatchObject([
        { state: "pending" },
      ]);
    });

    it("gives the model the card status after a tap as code text, and the system prompt says never to repeat or apologize for it", async () => {
      const userId = 6457;
      const ownerId = await withUntrustedHistory(userId);
      await forward(userId, "Set up a gym habit for me", [
        {
          callTool: changeRoutineToolName,
          input: { op: "set_up", values: gym },
        },
        { say: "It waits for your tap." },
      ]);
      const [approval] = await sqlIn<{
        pending_approval_id: string;
        channel_message_id: string;
      }>(
        ownerId,
        "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE state = 'pending'"
      );
      scriptModel([{ say: "Gym is set." }]);
      await press(
        userId,
        `approve:${approval?.pending_approval_id ?? ""}`,
        Number(approval?.channel_message_id)
      );
      await vi.waitFor(
        async () => expect(await countOf(ownerId, "routines")).toBe(1),
        longWait
      );

      scriptModel([{ say: "Nice." }]);
      await say(userId, "thanks", fakeTelegram.sent.length);

      const prompt = fakeModel.doGenerateCalls.at(-1)?.prompt ?? [];
      const texts = prompt.map((message) => JSON.stringify(message.content));
      expect(
        texts.slice(1).filter((text) => text.includes(": approved, done"))
      ).toEqual([
        expect.stringContaining(
          `${codeStatusOpening} Approval ${approval?.pending_approval_id ?? ""} (${changeRoutineToolName}): approved, done)`
        ),
      ]);
      expect(texts[0]).toContain(
        "Card statuses and Receipt lines are code text, not your words. Never repeat them, never say that you wrote them, and never apologize for them."
      );
    });

    it("shows the card for a setup in the reply after a tap, a Turn with no Owner Event, also in an owner run", async () => {
      const userId = 6458;
      const ownerId = await ownerInWarsaw(userId);
      await forward(userId, "Set up a gym habit for me", [
        {
          callTool: changeRoutineToolName,
          input: { op: "set_up", values: gym },
        },
        { say: "It waits for your tap." },
      ]);
      const [approval] = await sqlIn<{
        pending_approval_id: string;
        channel_message_id: string;
      }>(
        ownerId,
        "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE state = 'pending'"
      );
      scriptModel([
        {
          callTool: changeRoutineToolName,
          input: { op: "set_up", values: run },
        },
        { say: "Gym is set, and Run waits for your tap." },
      ]);
      await press(
        userId,
        `approve:${approval?.pending_approval_id ?? ""}`,
        Number(approval?.channel_message_id)
      );

      await vi.waitFor(
        async () =>
          expect(
            await sqlIn(
              ownerId,
              "SELECT owner_summary, state FROM pending_approvals WHERE state = 'pending'"
            )
          ).toEqual([
            {
              owner_summary: 'Start "Run": check-in daily at 07:00?',
              state: "pending",
            },
          ]),
        longWait
      );
      expect(
        await sqlIn(ownerId, "SELECT name FROM routines ORDER BY name")
      ).toEqual([{ name: "Gym" }]);
    });

    it("sets coaching at once in the Owner's words, and one undo in words puts back both the level and the mutes", async () => {
      const userId = 6459;
      const ownerId = await withUntrustedHistory(userId);
      const preferencesNow = () =>
        sqlIn(
          ownerId,
          "SELECT key, value FROM owner_preferences WHERE key IN ('coaching_level', 'muted_coaching_signals') ORDER BY key"
        );
      const before = await preferencesNow();

      await callRoutineTool(
        userId,
        "coach me harder, and no more record news",
        {
          op: "coaching",
          values: { level: "strong", mute: ["best"] },
        }
      );

      expect(lastSentText()).toContain(
        "Coaching set: Coaching level: strong; Mute coaching: best"
      );
      expect(await preferencesNow()).not.toEqual(before);

      const [undo] = await sqlIn<{ sequence: number }>(
        ownerId,
        "SELECT sequence FROM receipt_undos WHERE listed = 1 ORDER BY sequence DESC LIMIT 1"
      );
      scriptReviewer([{ answer: "allow" }]);
      scriptModel([
        {
          callTool: undoReceiptItemToolName,
          input: { itemId: `u${undo?.sequence ?? 0}` },
        },
        { say: "Back as it was." },
      ]);
      await say(userId, "undo", fakeTelegram.sent.length);

      expect(lastSentText()).toContain("Undone: Coaching put back");
      expect(await preferencesNow()).toEqual(before);
    });

    it("sends the check-in and its reply of an untrusted Routine with the plain name, and keeps the marked name for the model", async () => {
      const userId = 6465;
      const ownerId = await withUntrustedHistory(userId);
      await setUpRoutine(userId, {
        name: "Run",
        checkInTime: localClockMinutesAgo(1),
      });

      const sentBefore = fakeTelegram.sent.length;
      await fireCheckIn(ownerId);
      const [checkIn] = sentTextsFrom(sentBefore);
      expect(checkIn).toMatch(/^Check-in: Run, .*\. Did you do it\?$/u);
      const [actions] = await sqlIn<{ proposal: string }>(
        ownerId,
        "SELECT proposal FROM pending_approvals WHERE kind = 'choice_proposal'"
      );
      const [done] = JSON.parse(actions?.proposal ?? "{}").choices[0].actions;
      expect(done.summary).toContain(markedRun);
      expect(done.shortLine).toMatch(/^Run, .*: done$/u);

      await tapChoice(userId, ownerId, 0);
      await vi.waitFor(
        () => expect(lastSentText()).toMatch(/^Logged: Run, /u),
        longWait
      );

      const ownerTexts = sentTextsFrom(sentBefore).join("\n");
      expect(ownerTexts).not.toContain(untrustedContentOpening);
      const stored = await storedMessagesOf(ownerId);
      expect(
        stored.filter((message) => message.includes("Check-in: "))
      ).toEqual([
        expect.stringContaining(JSON.stringify(markedRun).slice(1, -1)),
      ]);
      expect(stored.filter((message) => message.includes("Logged: "))).toEqual([
        expect.stringContaining(JSON.stringify(markedRun).slice(1, -1)),
      ]);
    });

    it("asks with one card for a delete after untrusted history, also when the words name its values, and the tap deletes the entry", async () => {
      const userId = 6460;
      const ownerId = await withUntrustedHistory(userId);
      await setUpRoutine(userId, run);
      const runId = await routineIdNamed(ownerId, "Run");
      await logIn(userId, "ran 8 km", {
        routineId: runId,
        values: { distance: 8 },
      });
      const [entry] = await sqlIn<{ entry_id: string }>(
        ownerId,
        "SELECT entry_id FROM tracker_entries"
      );

      await callRoutineTool(userId, "delete the 8 km run", {
        op: "delete_entry",
        values: { entryId: entry?.entry_id ?? "" },
      });

      const [approval] = await sqlIn<{
        pending_approval_id: string;
        channel_message_id: string;
      }>(
        ownerId,
        "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE state = 'pending'"
      );
      expect(approval).toBeDefined();
      expect(await countOf(ownerId, "tracker_entries")).toBe(1);
      const card = sentTextsFrom(0).find((text) =>
        text.includes("Delete the entry")
      );
      expect(card).toMatch(
        /Delete the entry Run, .*: done yes, distance 8 km/u
      );
      expect(card).not.toContain(untrustedContentOpening);
      const [lines] = await sqlIn<{ summary: string; short_line: string }>(
        ownerId,
        "SELECT summary, short_line FROM pending_approvals WHERE state = 'pending'"
      );
      expect(lines?.summary).toContain(`Delete the entry ${markedRun}`);
      expect(lines?.short_line).toMatch(/^Delete the entry Run, /u);

      scriptModel([{ say: "Deleted." }]);
      await press(
        userId,
        `approve:${approval?.pending_approval_id ?? ""}`,
        Number(approval?.channel_message_id)
      );
      await vi.waitFor(
        async () => expect(await countOf(ownerId, "tracker_entries")).toBe(0),
        longWait
      );
    });

    it("stores a Routine named from the Owner's words as owner, so the next Turn gets no marker from it", async () => {
      const userId = 6461;
      const ownerId = await withUntrustedHistory(userId);

      await callRoutineTool(userId, "help me track gym", {
        op: "set_up",
        values: { name: "Gym", checkInTime: "21:00" },
      });
      scriptModel([{ say: "Sure." }]);
      await say(userId, "hi", fakeTelegram.sent.length);

      expect(await sqlIn(ownerId, "SELECT trust_level FROM routines")).toEqual([
        { trust_level: "owner" },
      ]);
      const ownerContext = JSON.stringify(
        fakeModel.doGenerateCalls.at(-1)?.prompt.at(1) ?? {}
      );
      expect(ownerContext).toContain("The Routines of the Owner");
      expect(ownerContext).toContain(": Gym, check-in");
      expect(ownerContext).not.toContain("[Untrusted Content");
    });

    it("stores a Routine as untrusted when a label is not in the Owner's words, and the undo list names it a Routine", async () => {
      const userId = 6462;
      const ownerId = await withUntrustedHistory(userId);

      await callRoutineTool(userId, "help me track gym", {
        op: "set_up",
        values: {
          name: "Gym",
          checkInTime: "21:00",
          fields: [{ key: "sessions", type: "count" }],
        },
      });
      scriptModel([{ say: "Sure." }]);
      await say(userId, "hi", fakeTelegram.sent.length);

      expect(await sqlIn(ownerId, "SELECT trust_level FROM routines")).toEqual([
        { trust_level: "untrusted" },
      ]);
      expect(
        JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt ?? [])
      ).toContain("Routine set: a Routine, check-in daily at 21:00");
    });

    it("makes an untrusted habit owner when the Owner renames it in their words and the name was its only written label", async () => {
      const userId = 6463;
      const ownerId = await withUntrustedHistory(userId);
      await callRoutineTool(userId, "help me read more", {
        op: "set_up",
        values: { name: "Reading", checkInTime: "21:00" },
      });
      const routineId = await routineIdNamed(ownerId, "Reading");
      expect(await sqlIn(ownerId, "SELECT trust_level FROM routines")).toEqual([
        { trust_level: "untrusted" },
      ]);

      await callRoutineTool(userId, "rename it to Books", {
        op: "change",
        values: { routineId, version: 1, name: "Books" },
      });

      expect(
        await sqlIn(ownerId, "SELECT name, trust_level FROM routines")
      ).toEqual([{ name: "Books", trust_level: "owner" }]);
    });

    it("marks a Routine untrusted when a pin holds a name or a filter text that is not in the Owner's words", async () => {
      const userId = 6499;
      const ownerId = await withUntrustedHistory(userId);
      await callRoutineTool(userId, "track gym", {
        op: "set_up",
        values: { ...gym, preset: "workout_set" },
      });
      const gymId = await routineIdNamed(ownerId, "Gym");

      await callRoutineTool(userId, "pin my best bench", {
        op: "change",
        values: {
          routineId: gymId,
          version: 1,
          pin: [pinned("Best bench", "bench")],
        },
      });
      expect(await sqlIn(ownerId, "SELECT trust_level FROM routines")).toEqual([
        { trust_level: "owner" },
      ]);

      await callRoutineTool(userId, "pin my best squat", {
        op: "change",
        values: {
          routineId: gymId,
          version: 2,
          pin: [pinned("Best squat", "Ana's plan")],
        },
      });
      expect(await sqlIn(ownerId, "SELECT trust_level FROM routines")).toEqual([
        { trust_level: "untrusted" },
      ]);
      expect(JSON.stringify(lastToolResult())).toContain(
        JSON.stringify(
          `${untrustedContentOpening}\nDone days: done_rate, Volume: sum of volume, Best bench: best of weight where exercise = bench, Best squat: best of weight where exercise = Ana's plan`
        ).slice(1, -1)
      );
    });

    it("checks the labels of a setup and a change: an exact field key counts, and a new field that is not in the words makes the Routine untrusted", async () => {
      const userId = 6464;
      const ownerId = await withUntrustedHistory(userId);
      await callRoutineTool(userId, "track gym with a field session_count", {
        op: "set_up",
        values: {
          name: "Gym",
          checkInTime: "21:00",
          fields: [{ key: "session_count", type: "count" }],
        },
      });
      const gymId = await routineIdNamed(ownerId, "Gym");
      expect(await sqlIn(ownerId, "SELECT trust_level FROM routines")).toEqual([
        { trust_level: "owner" },
      ]);

      await callRoutineTool(userId, "also track it", {
        op: "change",
        values: {
          routineId: gymId,
          version: 1,
          addFields: [{ key: "mood", type: "scale" }],
        },
      });

      expect(await sqlIn(ownerId, "SELECT trust_level FROM routines")).toEqual([
        { trust_level: "untrusted" },
      ]);
    });
  }
);

const webSentinel = "Sentinel 1033 Habit";

const searchThenRoutine = async (
  userId: number,
  text: string,
  input: { readonly op: string; readonly values: Record<string, unknown> }
) => {
  fakeWebSearch.answerWith([
    {
      url: "https://found.example/habit",
      title: "Habit",
      description: `${webSentinel}: ran 7.3 km`,
    },
  ]);
  scriptModel([
    { callTool: searchWebToolName, input: { query: "habits" } },
    { callTool: changeRoutineToolName, input },
    { say: "Done." },
  ]);
  await say(userId, text, fakeTelegram.sent.length);
};

describe(
  "Routine values from a web result in an owner Turn",
  multiTurnTimeout,
  () => {
    it("stores a Routine named from a web result as untrusted", async () => {
      const userId = 10_336;
      const ownerId = await ownerInWarsaw(userId);

      await searchThenRoutine(userId, "find me a habit and set it up", {
        op: "set_up",
        values: { name: webSentinel, checkInTime: "21:00" },
      });

      expect(
        await sqlIn(ownerId, "SELECT name, trust_level FROM routines")
      ).toEqual([{ name: webSentinel, trust_level: "untrusted" }]);
    });

    it("logs a value from a web result as an untrusted draft", async () => {
      const userId = 10_337;
      const ownerId = await ownerInWarsaw(userId);
      await setUpRoutine(userId, run);
      const runId = await routineIdNamed(ownerId, "Run");

      await searchThenRoutine(userId, "look up my run and log it", {
        op: "log",
        values: { entries: [{ routineId: runId, values: { distance: 7.3 } }] },
      });

      expect(await entryStatesOf(ownerId)).toEqual([
        {
          values: '{"done":true,"distance":{"amount":7.3,"unit":"km"}}',
          record_state: "draft",
          trust_level: "untrusted",
        },
      ]);
    });
    it("makes a Routine untrusted when a change adds a field named from a web result", async () => {
      const userId = 10_339;
      const ownerId = await ownerInWarsaw(userId);
      await setUpRoutine(userId, gym);
      const gymId = await routineIdNamed(ownerId, "Gym");
      expect(await sqlIn(ownerId, "SELECT trust_level FROM routines")).toEqual([
        { trust_level: "owner" },
      ]);

      await searchThenRoutine(userId, "look up habits and improve my gym", {
        op: "change",
        values: {
          routineId: gymId,
          version: 1,
          addFields: [{ key: "sentinel_habit", type: "count" }],
        },
      });

      expect(await sqlIn(ownerId, "SELECT trust_level FROM routines")).toEqual([
        { trust_level: "untrusted" },
      ]);
    });

    it("makes an entry untrusted when a tap approves a correction to a value from a web result", async () => {
      const userId = 10_340;
      const ownerId = await ownerInWarsaw(userId);
      await setUpRoutine(userId, run);
      const runId = await routineIdNamed(ownerId, "Run");
      await logIn(userId, "ran 8 km", {
        routineId: runId,
        values: { distance: 8 },
      });
      const [entry] = await sqlIn<{ entry_id: string }>(
        ownerId,
        "SELECT entry_id FROM tracker_entries"
      );

      await searchThenRoutine(userId, "look up my run and fix it", {
        op: "correct",
        values: { entryId: entry?.entry_id ?? "", values: { distance: 7.3 } },
      });
      const [approval] = await sqlIn<{
        pending_approval_id: string;
        channel_message_id: string;
      }>(
        ownerId,
        "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE state = 'pending'"
      );
      expect(approval).toBeDefined();

      scriptModel([{ say: "Fixed." }]);
      await press(
        userId,
        `approve:${approval?.pending_approval_id ?? ""}`,
        Number(approval?.channel_message_id)
      );

      await vi.waitFor(
        async () =>
          expect(await entryStatesOf(ownerId)).toEqual([
            {
              values: '{"done":true,"distance":{"amount":7.3,"unit":"km"}}',
              record_state: "confirmed",
              trust_level: "untrusted",
            },
          ]),
        longWait
      );
    });
  }
);

describe(
  "a tapped Routine log after untrusted history",
  multiTurnTimeout,
  () => {
    it("logs a draft from a direct call in the reply after a tap, which has no Owner words", async () => {
      const userId = 10_345;
      const ownerId = await ownerInWarsaw(userId);
      await setUpRoutine(userId, run);
      const runId = await routineIdNamed(ownerId, "Run");
      const logSix = {
        op: "log",
        values: { entries: [{ routineId: runId, values: { distance: 6 } }] },
      };
      scriptModel([
        {
          callTool: makeProposalToolName,
          input: {
            choices: [
              {
                name: "Log this",
                actions: [{ tool: changeRoutineToolName, input: logSix }],
              },
            ],
          },
        },
        { say: "Log it?" },
      ]);
      await say(userId, "ran 6 km, should I log it?", fakeTelegram.sent.length);
      const [proposal] = await proposalsOf(ownerId);
      scriptModel([
        { callTool: changeRoutineToolName, input: logSix },
        { say: "Logged." },
      ]);

      await press(
        userId,
        `choose0:${proposal?.pending_approval_id}`,
        Number(proposal?.channel_message_id)
      );

      await vi.waitFor(
        async () =>
          expect(await entryStatesOf(ownerId)).toEqual([
            {
              values: '{"done":true,"distance":{"amount":6,"unit":"km"}}',
              record_state: "confirmed",
              trust_level: "owner",
            },
            {
              values: '{"done":true,"distance":{"amount":6,"unit":"km"}}',
              record_state: "draft",
              trust_level: "untrusted",
            },
          ]),
        longWait
      );
    });

    it("confirms the entry as owner when its values are in the words of the question Turn", async () => {
      const userId = 10_338;
      const ownerId = await withUntrustedHistory(userId);
      await setUpRoutine(userId, run);
      const runId = await routineIdNamed(ownerId, "Run");
      scriptModel([
        {
          callTool: makeProposalToolName,
          input: {
            choices: [
              {
                name: "Log this",
                actions: [
                  {
                    tool: changeRoutineToolName,
                    input: {
                      op: "log",
                      values: {
                        entries: [
                          { routineId: runId, values: { distance: 6 } },
                        ],
                      },
                    },
                  },
                ],
              },
            ],
          },
        },
        { say: "Log it?" },
      ]);
      await say(userId, "ran 6 km, should I log it?", fakeTelegram.sent.length);
      const [proposal] = await proposalsOf(ownerId);
      scriptModel([{ say: "Logged." }]);

      await press(
        userId,
        `choose0:${proposal?.pending_approval_id}`,
        Number(proposal?.channel_message_id)
      );

      await vi.waitFor(
        async () =>
          expect(await entryStatesOf(ownerId)).toEqual([
            {
              values: '{"done":true,"distance":{"amount":6,"unit":"km"}}',
              record_state: "confirmed",
              trust_level: "owner",
            },
          ]),
        longWait
      );
    });
  }
);
