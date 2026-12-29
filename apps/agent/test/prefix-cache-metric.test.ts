import { beforeEach, describe, expect, it, vi } from "vitest";

import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { plannedMissOf } from "../src/personal-agent/prefix-cache.ts";
import type { EarlierCall } from "../src/personal-agent/prefix-cache.ts";
import { cacheLifetimeMinutes } from "../src/tracing/hit-rate-values.ts";
import { fakeMetrics, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

interface StepPoint {
  readonly plannedMiss: string | undefined;
  readonly task: string | undefined;
  readonly stepNumber: number | undefined;
  readonly inputTokens: number | undefined;
  readonly cachedTokens: number | undefined;
  readonly minutesSinceEarlierCall: number | undefined;
}

const stepPoints = (): readonly StepPoint[] =>
  fakeMetrics.modelStepDataPoints.map((point) => ({
    plannedMiss: point.blobs?.[1] as string | undefined,
    task: point.blobs?.[5] as string | undefined,
    stepNumber: point.doubles?.[5],
    inputTokens: point.doubles?.[1],
    cachedTokens: point.doubles?.[4],
    minutesSinceEarlierCall: point.doubles?.[8],
  }));

const ownerSays = async (userId: number, text: string, replies: number) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(replies), {
    timeout: 10_000,
  });
};

const earlierCall: EarlierCall = {
  lastCallAtMillis: 0,
  systemHash: "system-1",
  toolsHash: "tools-1",
  ownerContextHash: "owner-context-1",
  historyBreak: undefined,
};

const minutes = (count: number) => count * 60_000;

beforeEach(() => {
  resetFakes();
});

describe("Hit Rate metric of each model step", () => {
  it("records one data point for each model step, with no content of the Owner", async () => {
    const ownerId = await addOwner(100_308);
    scriptModel([
      { callTool: notesToolName, input: { op: "add", text: "My secret plan" } },
      { say: "Kept" },
    ]);

    await ownerSays(100_308, "Keep my secret plan", 1);

    expect(stepPoints()).toEqual([
      {
        plannedMiss: "no_earlier_call",
        task: "reply",
        stepNumber: 1,
        inputTokens: 42,
        cachedTokens: 12,
        minutesSinceEarlierCall: -1,
      },
      expect.objectContaining({
        plannedMiss: "none",
        task: "reply",
        stepNumber: 2,
      }),
    ]);
    expect(stepPoints()[1]?.minutesSinceEarlierCall).toBeGreaterThanOrEqual(0);
    for (const point of fakeMetrics.modelStepDataPoints) {
      expect(point.indexes).toEqual([ownerId]);
    }
    const everything = JSON.stringify(fakeMetrics.modelStepDataPoints);
    expect(everything).not.toContain("secret");
    expect(everything).not.toContain("Kept");
  });
});

describe("Planned miss of step 1", () => {
  const prefix = {
    systemHash: "system-1",
    toolsHash: "tools-1",
    ownerContextHash: "owner-context-1",
  };

  it("is none inside the cache lifetime with the same prefix", () => {
    expect(plannedMissOf(earlierCall, prefix, minutes(59))).toBeUndefined();
  });

  it("is the cache lifetime after it", () => {
    expect(
      plannedMissOf(earlierCall, prefix, minutes(cacheLifetimeMinutes + 1))
    ).toBe("cache_lifetime");
  });

  it("is a deploy when the system text or a tool definition changed", () => {
    expect(
      plannedMissOf(earlierCall, { ...prefix, systemHash: "system-2" }, 0)
    ).toBe("deploy");
    expect(
      plannedMissOf(earlierCall, { ...prefix, toolsHash: "tools-2" }, 0)
    ).toBe("deploy");
  });
});
