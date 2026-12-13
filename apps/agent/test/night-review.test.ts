import {
  abortAllDurableObjects,
  env,
  runInDurableObject,
} from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { UsageLedger } from "../src/model-gateway/usage-ledger.ts";
import { searchNotesToolName } from "../src/notes/search-notes-tool.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { nightReviewScheduleMessage } from "../src/schedule/active-schedule.ts";
import { cancelScheduleToolName } from "../src/schedule/cancel-schedule-tool.ts";
import { changeScheduleToolName } from "../src/schedule/change-schedule-tool.ts";
import {
  fakeMemoryReviewModel,
  fakeMetrics,
  fakeModel,
  fakeTelegram,
  holdMemoryReview,
  memoryReviewRequestsOf,
  resetFakes,
  scriptMemoryReview,
  scriptModel,
} from "./fakes.ts";
import type { ScriptedModelStep } from "./fakes.ts";
import {
  conversationRow,
  execute,
  keepNote,
  noteIdOf,
  rowsOf,
  tapApprove,
  waitForReplies,
} from "./forget-test-agent.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const { maxUnaskedChangesPerRun, ownerDailyCostLimitUsd } =
  defaultBehaviorConfig;

const longWait = { timeout: 10_000 };

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const says = async (
  fromUserId: number,
  text: string,
  steps: readonly ScriptedModelStep[] = [{ say: "Ok." }]
) => {
  await sends({ fromUserId, text }, steps);
};

const sends = async (
  message: Parameters<typeof textUpdate>[0],
  steps: readonly ScriptedModelStep[]
) => {
  const replies = fakeTelegram.sent.length;
  scriptModel(steps);
  await telegramWebhook(textUpdate({ messageId: 5000 + replies, ...message }));
  await vi.waitFor(
    () => expect(fakeTelegram.sent.length).toBeGreaterThan(replies),
    longWait
  );
};

const pendingEvents = (ownerId: string) =>
  rowsOf(ownerId, "SELECT event_id FROM inbox_events WHERE state = 'pending'");

const turnsEnd = (ownerId: string) =>
  vi.waitFor(
    async () => expect(await pendingEvents(ownerId)).toEqual([]),
    longWait
  );

const nightComes = async (ownerId: string) => {
  await turnsEnd(ownerId);
  await vi.waitFor(
    async () => expect(await nightSchedules(ownerId)).toHaveLength(1),
    longWait
  );
  await execute(ownerId, [
    `UPDATE schedules SET next_due_at = '${new Date(Date.now() - 1000).toISOString()}' WHERE action = 'night_review' AND state = 'active'`,
  ]);
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );
};

const night = async (ownerId: string) => {
  const before = await tracesOf(ownerId);
  await nightComes(ownerId);
  return vi.waitFor(async () => {
    const traces = await tracesOf(ownerId);
    expect(traces).toHaveLength(before.length + 1);
    expect(await pendingEvents(ownerId)).toEqual([]);
    return traces.at(-1);
  }, longWait);
};

const nightSchedules = (ownerId: string) =>
  rowsOf<{
    schedule_id: string;
    next_due_at: string;
    recurrence: string;
    recurrence_time_zone: string;
    set_by: string;
  }>(
    ownerId,
    "SELECT schedule_id, next_due_at, recurrence, recurrence_time_zone, set_by FROM schedules WHERE action = 'night_review' AND state = 'active'"
  );

const tracesOf = async (ownerId: string) => {
  const rows = await rowsOf<{ result: string; record: string }>(
    ownerId,
    "SELECT result, record FROM turn_traces WHERE result LIKE 'night_review%' ORDER BY sequence"
  );
  return rows.map(({ result, record }) => ({
    result,
    step: (JSON.parse(record) as { reviewSteps: unknown[] }).reviewSteps[0],
  }));
};

const savedNotes = (ownerId: string) =>
  rowsOf<{
    text: string;
    trust_level: string;
    source_channel_message_id: string;
    open_loop_state: string | null;
  }>(
    ownerId,
    "SELECT text, trust_level, source_channel_message_id, open_loop_state FROM notes ORDER BY captured_at"
  );

const noteTexts = async (ownerId: string) => {
  const notes = await savedNotes(ownerId);
  return notes.map(({ text }) => text);
};

const messageCursor = async (ownerId: string) => {
  const [row] = await rowsOf<{ cursor: string }>(
    ownerId,
    "SELECT cursor FROM night_review_steps WHERE step = 'memory'"
  );
  return (JSON.parse(row?.cursor ?? "{}") as { messages?: number }).messages;
};

const newestSequence = async (ownerId: string) => {
  const [row] = await rowsOf<{ sequence: number }>(
    ownerId,
    "SELECT max(sequence) AS sequence FROM inbox_events WHERE kind = 'OwnerMessage'"
  );
  return row?.sequence;
};

const save = (fact: string, message = "m1") => ({
  kind: "save",
  fact,
  message,
});

const nightPoints = () =>
  fakeMetrics.dataPoints.filter(({ blobs }) => blobs?.[0] === "night_review");

const memoryUsage = (ownerId: string) =>
  rowsOf(ownerId, "SELECT task FROM model_usage WHERE task = 'memory_review'");

beforeEach(() => {
  resetFakes();
});

describe("the Schedule of the Night Review", { timeout: 60_000 }, () => {
  it("is set once, daily at 03:00 in the known time zone, and the Schedule tools refuse it", async () => {
    const userId = 955_001;
    const ownerId = await ownerInWarsaw(userId);
    await says(userId, "hello");
    await says(userId, "hello again");
    await turnsEnd(ownerId);

    const [schedule, ...others] = await vi.waitFor(async () => {
      const found = await nightSchedules(ownerId);
      expect(found).not.toEqual([]);
      return found;
    }, longWait);

    expect(others).toEqual([]);
    expect(schedule).toMatchObject({
      recurrence_time_zone: "Europe/Warsaw",
      set_by: "owner",
    });
    expect(JSON.parse(schedule?.recurrence ?? "{}")).toEqual({
      _tag: "Daily",
      time: "03:00",
    });

    const scheduleId = schedule?.schedule_id ?? "";
    await says(userId, "stop the night review", [
      { callTool: cancelScheduleToolName, input: { scheduleId } },
      {
        callTool: changeScheduleToolName,
        input: { scheduleId, localDueTime: "2099-01-01T08:00" },
      },
      { say: "I cannot." },
    ]);

    const prompt = JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);
    expect(prompt.split(nightReviewScheduleMessage)).toHaveLength(3);
    expect(await nightSchedules(ownerId)).toEqual([schedule]);
  });
});

describe("a night", { timeout: 60_000 }, () => {
  it("keeps a fact of the day as a Note with its message as the source, in silence, with Usage, one Trace, and one metric", async () => {
    const userId = 955_010;
    const ownerId = await ownerInWarsaw(userId);
    await says(userId, "My sister Ana moves to Porto in May");
    const schedulesBefore = await rowsOf(
      ownerId,
      "SELECT schedule_id FROM schedules"
    );
    scriptMemoryReview([
      { changes: [save("Ana, the sister of the Owner, moves to Porto")] },
    ]);
    const sent = fakeTelegram.sent.length;

    const trace = await night(ownerId);

    const [request] = memoryReviewRequestsOf();
    expect(request?.ownerMessages).toEqual([
      {
        id: "m1",
        sentAt: expect.stringContaining("2026"),
        text: "My sister Ana moves to Porto in May",
      },
    ]);
    expect(fakeMemoryReviewModel.doGenerateCalls[0]?.tools ?? []).toEqual([]);
    expect(await savedNotes(ownerId)).toEqual([
      {
        text: "Ana, the sister of the Owner, moves to Porto",
        trust_level: "owner",
        source_channel_message_id: "5000",
        open_loop_state: null,
      },
    ]);
    expect(await rowsOf(ownerId, "SELECT schedule_id FROM schedules")).toEqual(
      expect.arrayContaining(schedulesBefore)
    );
    expect(await nightSchedules(ownerId)).toHaveLength(1);
    expect(fakeTelegram.sent).toHaveLength(sent);
    expect(await memoryUsage(ownerId)).toHaveLength(1);
    expect(trace).toEqual({
      result: "night_review_ran",
      step: {
        step: "memory",
        result: "changed",
        inputs: 1,
        changes: { save: 1 },
        dropped: 0,
      },
    });
    expect(nightPoints()).toEqual([
      {
        indexes: [ownerId],
        blobs: ["night_review", "changed", "", "", expect.any(String)],
        doubles: [1, 0, 1],
      },
    ]);
    const changes = await rowsOf<{ change_id: string; kind: string }>(
      ownerId,
      "SELECT change_id, kind FROM night_review_changes"
    );
    expect(changes).toEqual([{ change_id: expect.any(String), kind: "save" }]);
    expect(
      await rowsOf(
        ownerId,
        `SELECT json_extract(inverse, '$._tag') AS tag, listed FROM receipt_undos WHERE event_id = '${changes[0]?.change_id}'`
      )
    ).toEqual([{ tag: "RemoveNote", listed: 0 }]);
    expect(
      await rowsOf(
        ownerId,
        "SELECT kind FROM journal_entries WHERE kind = 'NoteCaptured'"
      )
    ).toHaveLength(1);

    const quiet = await night(ownerId);
    expect(quiet?.step).toMatchObject({ result: "no_input" });
    expect(fakeMemoryReviewModel.doGenerateCalls).toHaveLength(1);
  });

  it("gives the model only owner content", async () => {
    const userId = 955_020;
    const ownerId = await ownerInWarsaw(userId);
    await keepNote(ownerId, "The boat is blue", "seed-owner-note");
    await keepNote(ownerId, "The boat is UNTRUSTEDNOTE", "seed-outside-note");
    await execute(ownerId, [
      "UPDATE notes SET trust_level = 'untrusted' WHERE source_event_id = 'seed-outside-note'",
    ]);
    await says(userId, "first words", [{ say: "OWNERREPLY is here" }]);
    await says(userId, "where is the boat", [
      { callTool: searchNotesToolName, input: { query: "boat" } },
      { say: "It is UNTRUSTEDREPLY" },
    ]);
    await says(userId, "yes, the boat, done", [{ say: "Ok." }]);
    await sends(
      {
        fromUserId: userId,
        text: "FORWARDEDTEXT",
        forwardOrigin: {
          type: "user",
          sender_user: { id: 9, is_bot: false, first_name: "Ana" },
          date: 1_794_000_000,
        },
      },
      [{ say: "Ok." }]
    );
    await execute(ownerId, [
      `INSERT INTO conversation_messages (event_id, kind, message, trust_level, recorded_at) VALUES ('tool-turn', 'step', '{"role":"assistant","content":"TOOLRESULT"}', 'untrusted', '2026-12-01T10:00:00.000Z')`,
    ]);

    await night(ownerId);

    const [request] = memoryReviewRequestsOf();
    const sent = JSON.stringify(
      fakeMemoryReviewModel.doGenerateCalls[0]?.prompt
    );
    expect(request?.ownerMessages.map(({ text }) => text)).toEqual([
      "first words",
      "where is the boat",
      "yes, the boat, done",
    ]);
    expect(request?.ownerMessages[1]?.earlierReply).toBe("OWNERREPLY is here");
    expect(request?.ownerMessages[2]).not.toHaveProperty("earlierReply");
    expect(request?.notes.map(({ text }) => text)).toEqual([
      "The boat is blue",
    ]);
    for (const outside of [
      "UNTRUSTEDNOTE",
      "UNTRUSTEDREPLY",
      "FORWARDEDTEXT",
      "TOOLRESULT",
    ]) {
      expect(sent).not.toContain(outside);
    }
  });

  it("drops each change that fails its check, keeps the others, and saves at most the limit", async () => {
    const userId = 955_030;
    const ownerId = await ownerInWarsaw(userId);
    await keepNote(ownerId, "Ana lives in Porto", "seed-note");
    await execute(ownerId, [
      `INSERT INTO profile_entries (entry_id, owner_id, kind, text, source, source_event_id, added_at) VALUES ('entry-1', '${ownerId}', 'fact', 'Allergic to peanuts', 'owner', 'turn-profile', '2026-12-01T10:00:00.000Z')`,
    ]);
    await says(userId, "a long day with many facts");
    scriptMemoryReview([
      {
        changes: [
          save("Unknown message", "m9"),
          save("  ana lives in PORTO "),
          save("allergic to peanuts"),
          save(""),
          ...Array.from({ length: maxUnaskedChangesPerRun + 1 }, (_, index) =>
            save(`Fact ${index}`)
          ),
          save("Fact 0"),
        ],
      },
    ]);

    const trace = await night(ownerId);

    expect(await noteTexts(ownerId)).toEqual([
      "Ana lives in Porto",
      ...Array.from(
        { length: maxUnaskedChangesPerRun },
        (_, index) => `Fact ${index}`
      ),
    ]);
    expect(trace?.step).toMatchObject({
      changes: { save: maxUnaskedChangesPerRun },
      dropped: 6,
    });
  });

  it("never counts a Replaced Note with the same text and source as a saved fact", async () => {
    const userId = 955_032;
    const ownerId = await ownerInWarsaw(userId);
    await keepNote(ownerId, "Ana lives in Porto since May", "seed-note");
    await says(userId, "Ana lives in Porto");
    scriptMemoryReview([
      { changes: [save("Ana lives in Porto")] },
      { changes: [save("Ana lives in Porto")] },
    ]);
    await night(ownerId);
    await execute(ownerId, [
      "UPDATE notes SET replaced_by_note_id = (SELECT note_id FROM notes WHERE text = 'Ana lives in Porto since May') WHERE text = 'Ana lives in Porto'",
      `UPDATE night_review_steps SET cursor = '{"messages":0}'`,
    ]);

    const trace = await night(ownerId);

    expect(trace?.step).toMatchObject({ result: "no_change", dropped: 1 });
    expect(
      await rowsOf(ownerId, "SELECT change_id FROM night_review_changes")
    ).toHaveLength(1);
  });

  it("reads a very long Owner message", async () => {
    const userId = 955_031;
    const ownerId = await ownerInWarsaw(userId);
    await keepNote(ownerId, "word7 is kept", "seed-note");
    await says(
      userId,
      Array.from({ length: 900 }, (_, index) => `word${index}`).join(" ")
    );

    const trace = await night(ownerId);

    expect(trace?.step).toMatchObject({ result: "no_change", inputs: 1 });
    expect(memoryReviewRequestsOf()[0]?.notes).toHaveLength(1);
  });
});

describe("a night that fails", { timeout: 60_000 }, () => {
  it("writes nothing and moves no cursor at a reached Owner Cost Limit", async () => {
    const userId = 955_040;
    const ownerId = await ownerInWarsaw(userId);
    await says(userId, "My dog is Rex");
    const cursor = await messageCursor(ownerId);
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        UsageLedger.pipe(
          Effect.flatMap((ledger) =>
            ledger.record({ task: "reply" }, "model", {
              inputTokens: undefined,
              outputTokens: undefined,
              cachedInputTokens: undefined,
              costUsd: ownerDailyCostLimitUsd,
            })
          )
        )
      )
    );

    const trace = await night(ownerId);

    expect(trace).toMatchObject({
      result: "night_review_ran",
      step: { result: "cost_limit" },
    });
    expect(fakeMemoryReviewModel.doGenerateCalls).toEqual([]);
    expect(await messageCursor(ownerId)).toBe(cursor);
    expect(
      await rowsOf(ownerId, "SELECT failed_nights FROM night_review_steps")
    ).toEqual([{ failed_nights: 0 }]);
  });

  it("writes nothing after a failed call or an answer that does not decode, and passes the same input after 3 nights", async () => {
    const userId = 955_050;
    const ownerId = await ownerInWarsaw(userId);
    await says(userId, "My dog is Rex");
    const failedInput = await newestSequence(ownerId);
    const cursor = await messageCursor(ownerId);
    const sent = fakeTelegram.sent.length;

    scriptMemoryReview([
      { error: "down" },
      { error: "down" },
      { error: "down" },
    ]);
    expect(await night(ownerId)).toMatchObject({
      result: "night_review_failed",
      step: { result: "failed", inputs: 1 },
    });
    expect(await messageCursor(ownerId)).toBe(cursor);
    expect(fakeTelegram.sent).toHaveLength(sent);

    await says(userId, "My cat is Tom");
    scriptMemoryReview([
      {
        text: '{"changes":[{"kind":"save","fact":"Dog Rex","message":"m1"},{"kind":"other"}]}',
      },
    ]);
    await night(ownerId);
    expect(await messageCursor(ownerId)).toBe(cursor);

    scriptMemoryReview([{ text: "not json" }]);
    await night(ownerId);
    expect(await messageCursor(ownerId)).toBe(failedInput);
    expect(await noteTexts(ownerId)).toEqual([]);

    scriptMemoryReview([{ changes: [save("The cat is Tom")] }]);
    await night(ownerId);

    const messagesOfNights = memoryReviewRequestsOf().map(({ ownerMessages }) =>
      ownerMessages.map(({ text }) => text)
    );
    expect(messagesOfNights.slice(-3)).toEqual([
      ["My dog is Rex"],
      ["My dog is Rex"],
      ["My cat is Tom"],
    ]);
    expect(await noteTexts(ownerId)).toEqual(["The cat is Tom"]);
  });
});

describe("an Owner message during a night", { timeout: 60_000 }, () => {
  it("stops the run, is answered at once, and leaves the input for the next night", async () => {
    const userId = 955_060;
    const ownerId = await ownerInWarsaw(userId);
    await says(userId, "My dog is Rex");
    const cursor = await messageCursor(ownerId);
    const release = holdMemoryReview();
    scriptMemoryReview([{ changes: [save("The dog is Rex")] }]);
    await nightComes(ownerId);
    await vi.waitFor(
      () => expect(fakeMemoryReviewModel.doGenerateCalls).toHaveLength(1),
      longWait
    );

    await says(userId, "are you there?", [{ say: "Yes." }]);

    expect(fakeTelegram.sent.at(-1)?.body.text).toBe("Yes.");
    const [stopped] = await tracesOf(ownerId);
    expect(stopped?.step).toMatchObject({ result: "stopped" });
    release();
    await vi.waitFor(
      async () => expect(await memoryUsage(ownerId)).toHaveLength(1),
      longWait
    );
    expect(await noteTexts(ownerId)).toEqual([]);
    expect(await messageCursor(ownerId)).toBe(cursor);

    scriptMemoryReview([{ changes: [save("The dog is Rex")] }]);
    await night(ownerId);
    expect(await noteTexts(ownerId)).toEqual(["The dog is Rex"]);
  });
});

describe("a reset during a night", { timeout: 60_000 }, () => {
  it("before the write leaves no half change, and the run is done once after it", async () => {
    const userId = 955_070;
    const ownerId = await ownerInWarsaw(userId);
    await says(userId, "My dog is Rex");
    holdMemoryReview();
    scriptMemoryReview([{ changes: [save("The dog is Rex")] }]);
    await nightComes(ownerId);
    await vi.waitFor(
      () => expect(fakeMemoryReviewModel.doGenerateCalls).toHaveLength(1),
      longWait
    );
    await abortAllDurableObjects();
    expect(await noteTexts(ownerId)).toEqual([]);

    resetFakes();
    scriptMemoryReview([{ changes: [save("The dog is Rex")] }]);
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.fireDueSchedules()
    );
    await vi.waitFor(async () => {
      expect(await tracesOf(ownerId)).toHaveLength(1);
    }, longWait);

    expect(await noteTexts(ownerId)).toEqual(["The dog is Rex"]);
  });

  it("after the write makes no second call and no second change", async () => {
    const userId = 955_071;
    const ownerId = await ownerInWarsaw(userId);
    await says(userId, "My dog is Rex");
    scriptMemoryReview([{ changes: [save("The dog is Rex")] }]);
    const first = await night(ownerId);
    await execute(ownerId, [
      "UPDATE inbox_events SET state = 'pending' WHERE event_id = (SELECT last_run_event_id FROM night_review_steps)",
      "UPDATE schedules SET next_due_at = (SELECT due_at FROM inbox_events WHERE event_id = (SELECT last_run_event_id FROM night_review_steps)) WHERE action = 'night_review'",
      "INSERT INTO forget_guard (slot, forget_id, approval_id, opened_at) VALUES (0, 'test', 'test', '2026-12-01T10:00:00.000Z')",
      "DELETE FROM turn_traces WHERE result LIKE 'night_review%'",
      "DELETE FROM forget_guard",
    ]);
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.fireDueSchedules()
    );

    await vi.waitFor(
      async () => expect(await tracesOf(ownerId)).toEqual([first]),
      longWait
    );
    expect(fakeMemoryReviewModel.doGenerateCalls).toHaveLength(1);
    expect(await noteTexts(ownerId)).toEqual(["The dog is Rex"]);
  });

  it("writes no change and no cursor when the transaction fails", async () => {
    const userId = 955_072;
    const ownerId = await ownerInWarsaw(userId);
    await says(userId, "My dog is Rex");
    const cursor = await messageCursor(ownerId);
    await execute(ownerId, [
      "CREATE TRIGGER refuse_second BEFORE INSERT ON receipt_undos WHEN (SELECT count(*) FROM night_review_changes) = 2 BEGIN SELECT RAISE(ABORT, 'refused'); END",
    ]);
    scriptMemoryReview([{ changes: [save("Fact 1"), save("Fact 2")] }]);

    const trace = await night(ownerId);

    expect(trace).toMatchObject({ result: "night_review_failed" });
    expect(await noteTexts(ownerId)).toEqual([]);
    expect(
      await rowsOf(ownerId, "SELECT change_id FROM night_review_changes")
    ).toEqual([]);
    expect(
      await rowsOf(
        ownerId,
        "SELECT kind FROM journal_entries WHERE kind = 'NoteCaptured'"
      )
    ).toEqual([]);
    expect(await messageCursor(ownerId)).toBe(cursor);
  });
});

describe("a Forget and the Night Review", { timeout: 60_000 }, () => {
  it("removes the change with its Note, keeps the undo of the other change of that night, and a later run never reads the older chat again", async () => {
    const userId = 955_080;
    const ownerId = await ownerInWarsaw(userId);
    await says(userId, "Falcon costs 40k, and Ana lives in Porto");
    scriptMemoryReview([
      {
        changes: [save("Project Falcon costs 40k"), save("Ana lives in Porto")],
      },
    ]);
    await night(ownerId);
    const keptNoteId = await noteIdOf(ownerId, "Ana lives in Porto");
    const keptChanges = () =>
      rowsOf(
        ownerId,
        `SELECT change_id, note_ids, inverse, undone_at FROM night_review_changes JOIN receipt_undos ON event_id = change_id WHERE instr(note_ids, '${keptNoteId}') > 0`
      );
    const keptBefore = await keptChanges();
    expect(keptBefore).toHaveLength(1);
    await says(userId, "Falcon again, 40k is a lot");
    await execute(ownerId, [conversationRow("turn-old", "Falcon costs 40k")]);
    const noteId = await noteIdOf(ownerId, "Project Falcon costs 40k");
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
      textUpdate({ fromUserId: userId, text: "Forget the project" })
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
        expect(await noteTexts(ownerId)).toEqual(["Ana lives in Porto"]),
      longWait
    );
    const calls = fakeMemoryReviewModel.doGenerateCalls.length;

    const trace = await night(ownerId);

    expect(trace?.step).toMatchObject({ result: "no_input" });
    expect(fakeMemoryReviewModel.doGenerateCalls).toHaveLength(calls);
    expect(
      await rowsOf(ownerId, "SELECT change_id FROM night_review_changes")
    ).toHaveLength(1);
    expect(await keptChanges()).toEqual(keptBefore);
  });
});
