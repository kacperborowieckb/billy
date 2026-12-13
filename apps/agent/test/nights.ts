import { runInDurableObject } from "cloudflare:test";
import { expect, vi } from "vitest";

import { fakeTelegram, scriptModel } from "./fakes.ts";
import type { ScriptedModelStep } from "./fakes.ts";
import { agentOf, execute, rowsOf } from "./forget-test-agent.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

export const longWait = { timeout: 10_000 };

export const says = async (
  fromUserId: number,
  text: string,
  steps: readonly ScriptedModelStep[] = [{ say: "Ok." }]
) => {
  await sends({ fromUserId, text }, steps);
};

export const sends = async (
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

export const pendingEvents = (ownerId: string) =>
  rowsOf(ownerId, "SELECT event_id FROM inbox_events WHERE state = 'pending'");

export const turnsEnd = (ownerId: string) =>
  vi.waitFor(
    async () => expect(await pendingEvents(ownerId)).toEqual([]),
    longWait
  );

export const nightComes = async (ownerId: string) => {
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

export const night = async (ownerId: string) => {
  const before = await tracesOf(ownerId);
  await nightComes(ownerId);
  return vi.waitFor(async () => {
    const traces = await tracesOf(ownerId);
    expect(traces).toHaveLength(before.length + 1);
    expect(await pendingEvents(ownerId)).toEqual([]);
    return traces.at(-1);
  }, longWait);
};

export const nightSchedules = (ownerId: string) =>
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

export const tracesOf = async (ownerId: string) => {
  const rows = await rowsOf<{ result: string; record: string }>(
    ownerId,
    "SELECT result, record FROM turn_traces WHERE result LIKE 'night_review%' ORDER BY sequence"
  );
  return rows.map(({ result, record }) => ({
    result,
    step: (JSON.parse(record) as { reviewSteps: unknown[] }).reviewSteps[0],
  }));
};
