import { runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

import { settingsToolName } from "../src/settings/settings-names.ts";
import { useFakeClock } from "./fake-clock.ts";
import { fakeTelegram } from "./fakes.ts";
import { agentOf, execute, rowsOf } from "./forget-test-agent.ts";
import {
  brings,
  goal,
  labelsOfLast,
  lastSent,
  look,
  otherTopic,
  ownerWithGoal,
  picks,
  planRow,
  resultsOf,
} from "./goal-looks.ts";
import { brief, briefEnds, says, startMorning } from "./nights-and-briefs.ts";

const plan = "I made a training plan for the first week.";

const waits = { urgent: false };

const setting = (
  userId: number,
  text: string,
  input: Record<string, unknown>
) =>
  says(userId, text, [{ callTool: settingsToolName, input }, { say: "Ok." }]);

const turnsBriefOff = (userId: number) =>
  setting(userId, "no more briefs", { op: "brief", brief: "off" });

const helpsOf = async (ownerId: string, condition: string) => {
  const rows = await rowsOf<{ text: string }>(
    ownerId,
    `SELECT text FROM goal_helps WHERE ${condition} ORDER BY rowid`
  );
  return rows.map(({ text }) => text);
};

const toldHelps = (ownerId: string) => helpsOf(ownerId, "told_at IS NOT NULL");

const ownerWithWaitingHelp = async (userId: number) => {
  const ownerId = await ownerWithGoal(userId);
  await look(ownerId, "first", [picks(), otherTopic, brings(plan, waits)]);
  await turnsBriefOff(userId);
  expect(await helpsOf(ownerId, "told_at IS NULL")).toEqual([plan]);
  return ownerId;
};

const lastReasonOf = async (ownerId: string) => {
  const reasons = await rowsOf<{ reason: string }>(
    ownerId,
    "SELECT reason FROM wake_reasons WHERE subject_kind = 'goal_plan' ORDER BY rowid"
  );
  return reasons.at(-1)?.reason;
};

const goalPlanIdOf = async (ownerId: string) => {
  const row = await planRow(ownerId);
  return row?.goal_plan_id ?? "no plan";
};

useFakeClock();

beforeEach(startMorning);

describe("goal news while the Brief is off", { timeout: 60_000 }, () => {
  it("sends the waiting Goal Help with its buttons in one message of its own, once", async () => {
    const userId = 123_101;
    const ownerId = await ownerWithWaitingHelp(userId);
    const before = fakeTelegram.sent.length;

    await look(ownerId, "second");

    expect(fakeTelegram.sent).toHaveLength(before + 1);
    expect(lastSent().text).toBe(plan);
    expect(labelsOfLast()).toEqual(["Show me", "Not now"]);
    expect(await toldHelps(ownerId)).toEqual([plan]);
    expect(await lastReasonOf(ownerId)).toBe("help_ready");
    const [writeBack] = await rowsOf<{ message: string }>(
      ownerId,
      "SELECT message FROM conversation_messages ORDER BY rowid DESC LIMIT 1"
    );
    expect(writeBack?.message).toContain("[Goal, ");
    expect(writeBack?.message).toContain(plan);

    await look(ownerId, "third");
    expect(fakeTelegram.sent).toHaveLength(before + 1);
  });

  it("asks if a goal is reached, and says a new plan of the night once", async () => {
    const userId = 123_102;
    const ownerId = await ownerWithGoal(userId);
    const goalPlanId = await goalPlanIdOf(ownerId);
    await turnsBriefOff(userId);
    await execute(ownerId, [
      "UPDATE goal_plans SET started_by = 'night_review', shown_at = NULL",
      `INSERT INTO goal_plan_questions (question_id, goal_plan_id, evidence_id, opened_at) VALUES ('q1', '${goalPlanId}', 'e1', '2026-01-01T00:00:00.000Z')`,
    ]);

    await look(ownerId, "first");

    expect(lastSent().text).toContain(`I made a plan for your goal "${goal}"`);
    expect(lastSent().text).toContain("looks reached. Is it done?");
    expect(labelsOfLast()).toHaveLength(2);
    const [row] = await rowsOf<{ shown_at: string | null }>(
      ownerId,
      "SELECT shown_at FROM goal_plans"
    );
    expect(row?.shown_at).not.toBeNull();

    await setting(userId, "less of this", { op: "mutes", action: "mute" });
    const [mutes] = await rowsOf<{ value: string }>(
      ownerId,
      "SELECT value FROM owner_preferences WHERE key = 'muted_proactive_messages'"
    );
    expect(mutes?.value).toContain(goalPlanId);
  });

  it("waits in the Quiet Hours, and comes after them", async () => {
    const userId = 123_103;
    const ownerId = await ownerWithWaitingHelp(userId);
    await setting(userId, "do not write from 9 to 13", {
      op: "quiet_hours",
      start: "09:00",
      end: "13:00",
    });

    await look(ownerId, "second");
    expect(await toldHelps(ownerId)).toEqual([]);

    await setting(userId, "only at night", {
      op: "quiet_hours",
      start: "22:00",
      end: "08:00",
    });
    await look(ownerId, "third");
    expect(await toldHelps(ownerId)).toEqual([plan]);
  });

  it("waits when the send Budget of the day is used", async () => {
    const userId = 123_104;
    const ownerId = await ownerWithWaitingHelp(userId);
    await setting(userId, "no messages today", {
      op: "message_budget",
      sends: 0,
    });

    await look(ownerId, "second");

    expect(await toldHelps(ownerId)).toEqual([]);
    expect(await resultsOf(ownerId)).toHaveLength(2);
  });

  it("sends nothing again after a reset that follows the send, and still records it", async () => {
    const ownerId = await ownerWithWaitingHelp(123_108);
    await look(ownerId, "second");
    const sent = fakeTelegram.sent.length;
    await execute(ownerId, [
      "UPDATE inbox_events SET state = 'pending' WHERE event_id = (SELECT message_event_id FROM goal_helps)",
      "UPDATE goal_helps SET told_at = NULL",
      "UPDATE schedules SET state = 'active', next_due_at = (SELECT due_at FROM inbox_events WHERE event_id = (SELECT message_event_id FROM goal_helps)) WHERE action = 'quiet_look' AND text = 'second'",
    ]);

    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.fireDueSchedules()
    );
    await briefEnds(ownerId);

    expect(fakeTelegram.sent).toHaveLength(sent);
    expect(await toldHelps(ownerId)).toEqual([plan]);
  });

  it("sends nothing about a muted goal", async () => {
    const userId = 123_105;
    const ownerId = await ownerWithWaitingHelp(userId);
    await setting(userId, "less about the marathon", {
      op: "mutes",
      action: "mute",
      goalPlanIds: [await goalPlanIdOf(ownerId)],
    });

    await look(ownerId, "second");

    expect(await toldHelps(ownerId)).toEqual([]);
  });

  it("mutes the goal of the message on less of this", async () => {
    const userId = 123_106;
    const ownerId = await ownerWithWaitingHelp(userId);
    await look(ownerId, "second");

    await setting(userId, "less of this", { op: "mutes", action: "mute" });

    const [mutes] = await rowsOf<{ value: string }>(
      ownerId,
      "SELECT value FROM owner_preferences WHERE key = 'muted_proactive_messages'"
    );
    expect(mutes?.value).toContain(await goalPlanIdOf(ownerId));
  });

  it("waits for the Brief while the Brief is on", async () => {
    const ownerId = await ownerWithGoal(123_107);
    await look(ownerId, "first", [picks(), otherTopic, brings(plan, waits)]);
    const before = fakeTelegram.sent.length;

    await look(ownerId, "second");
    expect(fakeTelegram.sent).toHaveLength(before);

    await brief(ownerId);
    expect(await toldHelps(ownerId)).toEqual([plan]);
  });
});
