import { runInDurableObject } from "cloudflare:test";
import { DateTime } from "effect";
import { expect, vi } from "vitest";

import { endOnboardingTopicToolName } from "../src/onboarding/end-onboarding-topic-tool.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { advanceUntil } from "./fake-clock.ts";
import {
  fakeModel,
  fakeTelegram,
  instructionsAndContextOf,
  resetFakes,
  scriptMemoryReview,
  scriptModel,
} from "./fakes.ts";
import type { ScriptedModelStep } from "./fakes.ts";
import { agentOf, rowsOf, waitForReplies } from "./forget-test-agent.ts";
import { longWait } from "./nights.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

export const startMorning = () => {
  vi.setSystemTime(
    DateTime.toEpochMillis(
      DateTime.setPartsUtc(DateTime.nowUnsafe(), {
        hour: 10,
        minute: 0,
        second: 0,
        millisecond: 0,
      })
    )
  );
  resetFakes();
};

export const says = async (
  userId: number,
  text: string,
  steps: readonly ScriptedModelStep[] = [{ say: "Ok." }]
) => {
  const sent = fakeTelegram.sent.length;
  scriptModel(steps);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text, messageId: 7000 + sent })
  );
  await waitForReplies(sent + 1);
  vi.setSystemTime(Date.now() + 2000);
};

const endTopic = (topic: string) => ({
  callTool: endOnboardingTopicToolName,
  input: { topic, outcome: "skipped" },
});

export const ownerWithBrief = async (
  userId: number,
  endedTopics: readonly string[] = ["rhythm", "goals_habits", "services"]
) => {
  const ownerId = await addOwner(userId);
  await says(userId, "I am in Warsaw", [
    {
      callTool: settingsToolName,
      input: { op: "time_zone", timeZone: "Europe/Warsaw" },
    },
    ...endedTopics.map(endTopic),
    { say: "Done." },
  ]);
  return ownerId;
};

export const makeDue = (ownerId: string, which: string) =>
  agentOf(ownerId).then((agent) =>
    runInDurableObject(agent, (_, state) => {
      state.storage.sql.exec(
        `UPDATE schedules SET next_due_at = ? WHERE state = 'active' AND ${which}`,
        new Date(Date.now() - 1000).toISOString()
      );
      vi.setSystemTime(Date.now() + 2000);
    })
  );

export const fireDue = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );

const nightTraces = (ownerId: string) =>
  rowsOf<{ record: string }>(
    ownerId,
    "SELECT record FROM turn_traces WHERE result LIKE 'night_review%' ORDER BY sequence"
  );

export const night = async (
  ownerId: string,
  changes: readonly Record<string, unknown>[]
) => {
  scriptMemoryReview([{ changes }]);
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
  const before = await nightTraces(ownerId);
  await makeDue(ownerId, "action = 'night_review'");
  await fireDue(ownerId);
  return vi.waitFor(async () => {
    const traces = await nightTraces(ownerId);
    expect(traces).toHaveLength(before.length + 1);
    const { reviewSteps } = JSON.parse(traces.at(-1)?.record ?? "{}") as {
      reviewSteps: unknown[];
    };
    return reviewSteps[0];
  }, longWait);
};

export const briefEnds = (ownerId: string) =>
  advanceUntil(async () =>
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([])
  );

export const brief = async (
  ownerId: string,
  steps: readonly ScriptedModelStep[] = [{ say: "Good morning." }]
) => {
  const calls = fakeModel.doGenerateCalls.length;
  scriptModel(steps);
  await makeDue(ownerId, "set_by = 'agent'");
  await fireDue(ownerId);
  await vi.waitFor(
    () => expect(fakeModel.doGenerateCalls.length).toBeGreaterThan(calls),
    longWait
  );
  await briefEnds(ownerId);
  return instructionsAndContextOf(
    fakeModel.doGenerateCalls.at(-1)?.prompt ?? []
  );
};
