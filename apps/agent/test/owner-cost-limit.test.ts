import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { CostLimitsResponseSchema } from "../src/edge/operator-contract.ts";
import { Journal } from "../src/journal/journal.ts";
import { UsageLedger } from "../src/model-gateway/usage-ledger.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import {
  fakeMetrics,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { agentOf } from "./mcp-approval-flow.ts";
import {
  addOwner,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const { ownerDailyCostLimitUsd, ownerMonthlyCostLimitUsd } =
  defaultBehaviorConfig;

beforeEach(() => {
  resetFakes();
});

let nextMessageId = 900;

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<A, E, UsageLedger | Journal | Schedules>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const recordCost = (ownerId: string, costUsd: number) =>
  inAgent(
    ownerId,
    UsageLedger.pipe(
      Effect.flatMap((ledger) =>
        ledger.record({ task: "reply" }, "model", {
          inputTokens: undefined,
          outputTokens: undefined,
          cachedInputTokens: undefined,
          costUsd,
        })
      )
    )
  );

const journalOf = (ownerId: string, tag: string) =>
  inAgent(
    ownerId,
    Journal.pipe(
      Effect.flatMap((journal) => journal.read),
      Effect.map((entries) =>
        entries
          .map((entry) => entry.record)
          .filter((record) => record._tag === tag)
      )
    )
  );

const sentTexts = () => fakeTelegram.sent.map((sent) => sent.body.text);

const say = async (userId: number, text: string) => {
  const before = fakeTelegram.sent.length;
  nextMessageId += 1;
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text, messageId: nextMessageId })
  );
  await vi.waitFor(() =>
    expect(fakeTelegram.sent.length).toBeGreaterThan(before)
  );
};

const setLimit = async (
  ownerId: string,
  window: "daily" | "monthly",
  limit: number | "unlimited" | null
) => {
  const agent = await agentOf(ownerId);
  return agent.setCostLimit(window, limit);
};

const ownerWithModelReady = async (userId: number) => {
  const ownerId = await addOwner(userId);
  scriptModel([{ say: "Hello" }, { say: "Again" }, { say: "Once more" }]);
  return ownerId;
};

describe("the Owner Cost Limit stops a reply Turn", () => {
  it("sends the fixed notice and makes no model call when the daily default is spent", async () => {
    const ownerId = await ownerWithModelReady(71_001);
    await recordCost(ownerId, ownerDailyCostLimitUsd);

    await say(71_001, "hi");

    expect(sentTexts().at(-1)).toMatch(
      /^I have reached my daily limit, so I cannot answer now\. It resets at .* \(UTC\)\./u
    );
    expect(fakeModel.doGenerateCalls).toHaveLength(0);
    expect(await journalOf(ownerId, "OwnerCostLimitReached")).toMatchObject([
      { window: "daily", limitUsd: ownerDailyCostLimitUsd, turnKind: "reply" },
    ]);
    expect(
      fakeMetrics.dataPoints.some(
        (point) =>
          point.blobs?.[0] === "owner_cost_limit" &&
          point.blobs[1] === "reached"
      )
    ).toBe(true);
  });

  it("names the monthly window when only the monthly limit is reached", async () => {
    const ownerId = await ownerWithModelReady(71_002);
    await setLimit(ownerId, "daily", "unlimited");
    await recordCost(ownerId, ownerMonthlyCostLimitUsd);

    await say(71_002, "hi");

    expect(sentTexts().at(-1)).toContain("my monthly limit");
    expect(fakeModel.doGenerateCalls).toHaveLength(0);
  });

  it("does not stop an Owner whose windows are unlimited, and never warns", async () => {
    const ownerId = await ownerWithModelReady(71_003);
    await setLimit(ownerId, "daily", "unlimited");
    await setLimit(ownerId, "monthly", "unlimited");
    await recordCost(ownerId, 1000);

    await say(71_003, "hi");

    expect(sentTexts()).toEqual(["Hello"]);
  });

  it("uses a custom limit for one Owner and the default again after null", async () => {
    const ownerId = await ownerWithModelReady(71_004);
    await recordCost(ownerId, 1);
    await setLimit(ownerId, "daily", 1);

    await say(71_004, "hi");
    expect(sentTexts().at(-1)).toContain("my daily limit");

    await setLimit(ownerId, "daily", null);
    await say(71_004, "again");
    expect(sentTexts().at(-1)).toBe("Hello");
  });

  it("lets a Turn that passes the limit finish, then stops the next one", async () => {
    const ownerId = await ownerWithModelReady(71_005);
    await setLimit(ownerId, "daily", 1);
    await setLimit(ownerId, "monthly", "unlimited");

    await say(71_005, "hi");
    await recordCost(ownerId, 2);
    await say(71_005, "again");

    expect(sentTexts()[0]).toBe("Hello");
    expect(sentTexts().at(-1)).toContain("my daily limit");
  });
});

describe("the Owner Cost Limit warning", () => {
  it("is sent once after a reply when the share is used, and not again in the same window", async () => {
    const ownerId = await ownerWithModelReady(71_006);
    await setLimit(ownerId, "monthly", "unlimited");
    await recordCost(ownerId, ownerDailyCostLimitUsd * 0.85);

    await say(71_006, "hi");
    await vi.waitFor(() => expect(sentTexts()).toHaveLength(2));
    await say(71_006, "again");
    await say(71_006, "third");

    expect(sentTexts()[0]).toBe("Hello");
    expect(sentTexts()[1]).toMatch(
      /^Heads up: I have used 85% of my daily limit\. It resets at /u
    );
    expect(sentTexts().slice(2)).toEqual(["Again", "Once more"]);
    expect(await journalOf(ownerId, "OwnerCostLimitWarned")).toHaveLength(1);
  });

  it("is sent for each window that reaches the share", async () => {
    const ownerId = await ownerWithModelReady(71_012);
    await setLimit(ownerId, "daily", 1);
    await setLimit(ownerId, "monthly", 1);
    await recordCost(ownerId, 0.85);

    await say(71_012, "hi");
    await vi.waitFor(() => expect(sentTexts()).toHaveLength(3));

    expect(sentTexts().slice(1)).toEqual([
      expect.stringContaining("85% of my daily limit"),
      expect.stringContaining("85% of my monthly limit"),
    ]);
    expect(await journalOf(ownerId, "OwnerCostLimitWarned")).toHaveLength(2);
  });

  it("is not sent below the share", async () => {
    const ownerId = await ownerWithModelReady(71_007);
    await recordCost(ownerId, ownerDailyCostLimitUsd * 0.5);

    await say(71_007, "hi");

    expect(sentTexts()).toEqual(["Hello"]);
  });
});

interface OperatorCall {
  readonly method: "GET" | "POST";
  readonly path: string;
  readonly body?: unknown;
  readonly token?: string;
}

const operatorRequest = ({
  method,
  path,
  body,
  token = env.OPERATOR_TOKEN,
}: OperatorCall) =>
  sendToEdge(
    new Request(`https://agent.test${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  );

const statusOf = async (call: OperatorCall) => {
  const response = await operatorRequest(call);
  return response.status;
};

const setOverride = (ownerId: string, window: string, limit: unknown) =>
  operatorRequest({
    method: "POST",
    path: "/operator/cost-limits",
    body: { ownerId, window, limit },
  });

const overrideStatus = async (
  ownerId: string,
  window: string,
  limit: unknown
) => {
  const response = await setOverride(ownerId, window, limit);
  return response.status;
};

const readLimits = async (ownerId: string) => {
  const response = await operatorRequest({
    method: "GET",
    path: `/operator/cost-limits?ownerId=${ownerId}`,
  });
  return Schema.decodeUnknownSync(CostLimitsResponseSchema)(
    await response.json()
  );
};

describe("the Operator route of the Owner Cost Limit", () => {
  it("refuses a wrong token, an unknown Owner, and an invalid body", async () => {
    const ownerId = await addOwner(71_008);

    expect(
      await statusOf({
        method: "GET",
        path: `/operator/cost-limits?ownerId=${ownerId}`,
        token: "wrong",
      })
    ).toBe(401);
    expect(
      await statusOf({
        method: "GET",
        path: "/operator/cost-limits?ownerId=nobody",
      })
    ).toBe(404);
    expect(
      await statusOf({ method: "GET", path: "/operator/cost-limits" })
    ).toBe(400);
    expect(await overrideStatus(ownerId, "weekly", 1)).toBe(400);
    expect(await overrideStatus(ownerId, "daily", -1)).toBe(400);
  });

  it("reads the defaults, sets a custom limit and unlimited, and returns to the default", async () => {
    const ownerId = await addOwner(71_009);
    await recordCost(ownerId, 0.5);

    expect(await readLimits(ownerId)).toMatchObject([
      {
        window: "daily",
        limit: ownerDailyCostLimitUsd,
        source: "default",
        spentUsd: 0.5,
      },
      {
        window: "monthly",
        limit: ownerMonthlyCostLimitUsd,
        source: "default",
        spentUsd: 0.5,
      },
    ]);

    expect(await overrideStatus(ownerId, "daily", 7)).toBe(200);
    await setOverride(ownerId, "monthly", "unlimited");
    expect(await readLimits(ownerId)).toMatchObject([
      { window: "daily", limit: 7, source: "operator" },
      { window: "monthly", limit: "unlimited", source: "operator" },
    ]);

    await setOverride(ownerId, "daily", null);
    expect(await readLimits(ownerId)).toMatchObject([
      { window: "daily", limit: ownerDailyCostLimitUsd, source: "default" },
      { window: "monthly", limit: "unlimited" },
    ]);
  });
});

const seedScheduledPrompt = (ownerId: string, setBy: "owner" | "agent") =>
  inAgent(
    ownerId,
    Effect.gen(function* seedEffect() {
      const schedules = yield* Schedules;
      const now = yield* DateTime.now;
      yield* schedules.set({
        action: { _tag: "RunPrompt", prompt: "Check my notes" },
        setBy,
        dueAt: DateTime.subtract(now, { seconds: 5 }),
        sourceEventId: "seed",
      });
    })
  );

const fireTheAlarm = async (ownerId: string) => {
  const agent = await agentOf(ownerId);
  return runInDurableObject(agent, (instance) => instance.fireDueSchedules());
};

describe("a Scheduled Task and the Brief at the Owner Cost Limit", () => {
  it("skips an Owner Scheduled Task with a notice and no model call", async () => {
    const ownerId = await ownerWithModelReady(71_010);
    await say(71_010, "hi");
    const calls = fakeModel.doGenerateCalls.length;
    await recordCost(ownerId, ownerDailyCostLimitUsd);
    await seedScheduledPrompt(ownerId, "owner");

    await fireTheAlarm(ownerId);

    await vi.waitFor(() => expect(sentTexts()).toHaveLength(2));
    expect(sentTexts()[1]).toBe(
      'Your Scheduled Task "Check my notes" was skipped because I have reached my daily limit.'
    );
    expect(fakeModel.doGenerateCalls).toHaveLength(calls);
  });

  it("skips a Proactive Turn with no message and no model call", async () => {
    const ownerId = await ownerWithModelReady(71_011);
    await say(71_011, "hi");
    const calls = fakeModel.doGenerateCalls.length;
    await recordCost(ownerId, ownerDailyCostLimitUsd);
    await seedScheduledPrompt(ownerId, "agent");

    await fireTheAlarm(ownerId);

    await vi.waitFor(async () =>
      expect(await journalOf(ownerId, "OwnerCostLimitReached")).toHaveLength(1)
    );
    expect(sentTexts()).toEqual(["Hello"]);
    expect(fakeModel.doGenerateCalls).toHaveLength(calls);
  });
});
