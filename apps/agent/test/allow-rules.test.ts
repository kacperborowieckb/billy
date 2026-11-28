import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeMcpTools } from "../control/fake-mcp-server.ts";
import { reviewStoppedNotice } from "../src/auto-review/turn-review.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import {
  secondTestMcpCatalogId,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { removeMcpConnection } from "../src/mcp/receive-mcp-copy.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import {
  fakeMcpServer,
  fakeModel,
  fakeReviewerModel,
  fakeReviewLimits,
  fakeTelegram,
  holdReviewer,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import type { ScriptedReview } from "./fakes.ts";
import {
  addOwner,
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const hubOf = (ownerId: string) => env.MCP_HUB.getByName(ownerId);

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string,
  ...bindings: string[]
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query, ...bindings).toArray()
  );

const approvalsOf = (ownerId: string) =>
  rowsOf<{
    pending_approval_id: string;
    state: string;
    channel_message_id: string;
    reviewer_reason: string | null;
  }>(ownerId, "SELECT * FROM pending_approvals ORDER BY position");

const rulesOf = (ownerId: string) =>
  rowsOf<{ tool: string; allow_rule_id: string; expires_at: string }>(
    ownerId,
    "SELECT * FROM allow_rules ORDER BY tool"
  );

const journalOf = async (ownerId: string, kind: string) => {
  const rows = await rowsOf<{ record: string }>(
    ownerId,
    "SELECT record FROM journal_entries WHERE kind = ? ORDER BY sequence",
    kind
  );
  return rows.map((row) => JSON.parse(row.record));
};

const ownerWithConnections = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  await Promise.all(
    [testMcpCatalogId, secondTestMcpCatalogId].map((catalogId) =>
      hubOf(ownerId).addConnection(
        catalogId,
        defaultBehaviorConfig.mcpConnectTimeoutMillis
      )
    )
  );
  return ownerId;
};

const sentTexts = () => fakeTelegram.sent.map((message) => message.body.text);

const waitForText = (text: string, sentBefore = 0) =>
  vi.waitFor(() => expect(sentTexts().slice(sentBefore)).toContain(text), {
    timeout: 15_000,
  });

const callOf = (
  tool: string,
  args: Record<string, unknown> = {},
  connection = testMcpCatalogId
) => ({
  callTool: callMcpToolToolName,
  input: { connection, tool, arguments: args },
});

const toolsCalled = () => fakeMcpServer.calls.map(({ tool }) => tool);

interface Request {
  readonly userId: number;
  readonly calls: readonly ReturnType<typeof callOf>[];
  readonly reviews?: readonly ScriptedReview[];
  readonly reply: string;
}

const request = async ({ userId, calls, reviews = [], reply }: Request) => {
  scriptModel([...calls, { say: reply }]);
  scriptReviewer(reviews);
  const sentBefore = fakeTelegram.sent.length;
  await telegramWebhook(textUpdate({ fromUserId: userId, text: reply }));
  await waitForText(reply, sentBefore);
};

const pendingApprovalOf = async (ownerId: string) => {
  const approval = await vi.waitFor(async () => {
    const rows = await approvalsOf(ownerId);
    const pending = rows.findLast((row) => row.state === "pending");
    expect(pending).toBeDefined();
    return pending;
  });
  if (approval === undefined) {
    throw new Error("No Pending Approval");
  }
  return approval;
};

const press = async (
  userId: number,
  ownerId: string,
  answer: "approve" | "reject"
) => {
  const approval = await pendingApprovalOf(ownerId);
  await telegramWebhook(
    pressUpdate({
      fromUserId: userId,
      data: `${answer}:${approval.pending_approval_id}`,
      messageId: Number(approval.channel_message_id),
    })
  );
  await vi.waitFor(async () => {
    const rows = await approvalsOf(ownerId);
    expect(
      rows.find(
        (row) => row.pending_approval_id === approval.pending_approval_id
      )?.state
    ).toBe(answer === "approve" ? "executed" : "rejected");
  });
  return approval.pending_approval_id;
};

const approve = async (
  userId: number,
  ownerId: string,
  reply = "Approved and done."
) => {
  scriptModel([{ say: reply }]);
  const approvalId = await press(userId, ownerId, "approve");
  await waitForText(reply);
  return approvalId;
};

const ownerWithRule = async (userId: number) => {
  const ownerId = await ownerWithConnections(userId);
  await request({
    userId,
    calls: [callOf("create_page", { title: "First" })],
    reply: "This waits.",
  });
  const allowRuleId = await approve(userId, ownerId);
  return { ownerId, allowRuleId };
};

const expireRules = (ownerId: string) =>
  rowsOf(
    ownerId,
    "UPDATE allow_rules SET expires_at = ?",
    "2000-01-01T00:00:00.000Z"
  );

const statesOf = async (ownerId: string) => {
  const rows = await approvalsOf(ownerId);
  return rows.map((row) => row.state);
};

const multiTurn = { timeout: 30_000 };

const scheduleTaskDueNow = Effect.gen(function* scheduleTaskDueNowEffect() {
  const schedules = yield* Schedules;
  yield* schedules.set({
    action: { _tag: "RunPrompt", prompt: "Create a page" },
    setBy: "owner",
    dueAt: DateTime.subtract(yield* DateTime.now, { seconds: 5 }),
    sourceEventId: "seed",
  });
});

beforeEach(() => {
  resetFakes();
});

describe("a tool call under an allow rule", multiTurn, () => {
  it("starts the rule with the Approve press, then runs the same tool with no Pending Approval and names the rule in the Journal", async () => {
    const { ownerId, allowRuleId } = await ownerWithRule(9801);

    expect(await journalOf(ownerId, "AllowRuleStarted")).toEqual([
      {
        _tag: "AllowRuleStarted",
        eventId: expect.any(String),
        allowRuleId,
        catalogId: testMcpCatalogId,
        tool: "create_page",
        expiresAt: expect.any(String),
      },
    ]);

    await request({
      userId: 9801,
      calls: [callOf("create_page", { title: "Second" })],
      reviews: [{ answer: "allow" }],
      reply: "Second page created.",
    });

    expect(fakeMcpServer.calls).toEqual([
      { tool: "create_page", arguments: { title: "First" } },
      { tool: "create_page", arguments: { title: "Second" } },
    ]);
    expect(await statesOf(ownerId)).toEqual(["executed"]);
    expect(fakeTelegram.sent.at(-1)?.body).toMatchObject({
      text: "Second page created.",
    });
    expect(fakeTelegram.sent.at(-1)?.body.reply_markup).toBeUndefined();
    const calls = await journalOf(ownerId, "McpToolCalled");
    expect(calls.map((call) => call.allowRuleId)).toEqual([
      undefined,
      allowRuleId,
    ]);
    expect(await journalOf(ownerId, "AutoReviewed")).toEqual([
      {
        _tag: "AutoReviewed",
        eventId: expect.any(String),
        toolName: callMcpToolToolName,
        answer: "allow",
        allowRuleId,
      },
    ]);
  });

  it("runs in the reply Turn that answers the approved call", async () => {
    const ownerId = await ownerWithConnections(9802);
    await request({
      userId: 9802,
      calls: [callOf("create_page", { title: "First" })],
      reply: "This waits.",
    });
    scriptModel([
      callOf("create_page", { title: "Second" }),
      { say: "Both created." },
    ]);
    scriptReviewer([{ answer: "allow" }]);

    await press(9802, ownerId, "approve");
    await waitForText("Both created.");

    expect(toolsCalled()).toEqual(["create_page", "create_page"]);
    expect(await statesOf(ownerId)).toEqual(["executed"]);
  });

  it.each([
    {
      name: "ask",
      userId: 9803,
      reviews: [{ answer: "ask", reason: "Not asked for." }] as const,
    },
    {
      name: "refuse",
      userId: 9804,
      reviews: [{ answer: "refuse", reason: "Not asked for." }] as const,
    },
    {
      name: "a failure",
      userId: 9805,
      reviews: [{ error: "The reviewer is down" }] as const,
    },
    { name: "a timeout", userId: 9806, reviews: [{ hang: true }] as const },
  ])(
    "gives the Approval message of a call with no rule after $name of the reviewer",
    async ({ userId, reviews }) => {
      const ownerId = await ownerWithConnections(userId);
      await request({
        userId,
        calls: [callOf("create_page", { title: "First" })],
        reply: "This waits.",
      });
      const withoutRule = fakeTelegram.sent.map(({ body }) => body.text);
      await approve(userId, ownerId);
      const sentBefore = fakeTelegram.sent.length;
      fakeReviewLimits.timeoutMillis = 200;

      await request({
        userId,
        calls: [callOf("create_page", { title: "First" })],
        reviews,
        reply: "This waits.",
      });
      await pendingApprovalOf(ownerId);

      expect(fakeReviewerModel.doGenerateCalls).not.toHaveLength(0);
      expect(
        fakeTelegram.sent.slice(sentBefore).map(({ body }) => body.text)
      ).toEqual(withoutRule);
      expect(toolsCalled()).toEqual(["create_page"]);
      const approvals = await approvalsOf(ownerId);
      expect(approvals.map((row) => row.reviewer_reason)).toEqual([null, null]);
    }
  );

  it("keeps the reply of the model after refusals that reach the refusal limit", async () => {
    const { ownerId } = await ownerWithRule(9807);
    const refusal = { answer: "refuse", reason: "Not asked for." } as const;

    await request({
      userId: 9807,
      calls: ["A", "B", "C"].map((title) => callOf("create_page", { title })),
      reviews: [refusal, refusal, refusal],
      reply: "These wait.",
    });

    expect(sentTexts()).not.toContain(reviewStoppedNotice);
    await vi.waitFor(async () =>
      expect(await statesOf(ownerId)).toEqual([
        "executed",
        "pending",
        "pending",
        "pending",
      ])
    );
    expect(toolsCalled()).toEqual(["create_page"]);
  });

  it("does not run when the same step reaches the refusal limit of Auto-review", async () => {
    const { ownerId } = await ownerWithRule(9808);
    const refusal = { answer: "refuse", reason: "Not asked for." } as const;
    scriptModel([
      {
        callTools: [
          callOf("create_page", { title: "Second" }),
          callOf("rename_page", { id: "1", title: "A" }),
          callOf("rename_page", { id: "2", title: "B" }),
          callOf("rename_page", { id: "3", title: "C" }),
        ].map(({ callTool, input }) => ({ tool: callTool, input })),
      },
    ]);
    scriptReviewer([{ answer: "allow" }, refusal, refusal, refusal]);

    await telegramWebhook(textUpdate({ fromUserId: 9808, text: "do it all" }));
    await waitForText(reviewStoppedNotice);

    expect(toolsCalled()).toEqual(["create_page"]);
    expect(await statesOf(ownerId)).toEqual(["executed"]);
  });

  it("asks for every call of a step whose rule ends during a review, with no new model call", async () => {
    const { ownerId } = await ownerWithRule(9810);
    const modelCallsBefore = fakeModel.doGenerateCalls.length;
    const release = holdReviewer(1);
    scriptModel([
      {
        callTools: ["Second", "Third"].map((title) => {
          const { callTool, input } = callOf("create_page", { title });
          return { tool: callTool, input };
        }),
      },
      { say: "Both wait." },
    ]);
    scriptReviewer([{ answer: "allow" }, { answer: "allow" }]);
    await telegramWebhook(textUpdate({ fromUserId: 9810, text: "do both" }));
    await vi.waitFor(() =>
      expect(fakeReviewerModel.doGenerateCalls).toHaveLength(2)
    );

    await expireRules(ownerId);
    release();
    await waitForText("Both wait.");

    expect(toolsCalled()).toEqual(["create_page"]);
    await vi.waitFor(async () =>
      expect(await statesOf(ownerId)).toEqual([
        "executed",
        "pending",
        "pending",
      ])
    );
    expect(sentTexts().at(-1)).toMatch(
      /create page "Second"[\s\S]*create page "Third"/u
    );
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCallsBefore + 2);
    expect(
      JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)
    ).not.toContain("allow rule");
  });

  it("is not checked in a Side Session", async () => {
    const { ownerId } = await ownerWithRule(9809);
    scriptModel([
      callOf("create_page", { title: "Second" }),
      { say: "I would create a page." },
    ]);
    scriptReviewer([{ answer: "allow" }]);
    await runInDurableObject(await agentOf(ownerId), async (instance) => {
      await instance.runtime.runPromise(scheduleTaskDueNow);
      await instance.fireDueSchedules();
    });

    await waitForText("I would create a page.");

    expect(toolsCalled()).toEqual(["create_page"]);
    expect(fakeReviewerModel.doGenerateCalls).toEqual([]);
    expect(await statesOf(ownerId)).toEqual(["executed"]);
  });
});

const expectAsksWithNoReview = async (
  userId: number,
  ownerId: string,
  call: ReturnType<typeof callOf>
) => {
  const callsBefore = fakeMcpServer.calls.length;
  const reviewsBefore = fakeReviewerModel.doGenerateCalls.length;

  await request({
    userId,
    calls: [call],
    reviews: [{ answer: "allow" }],
    reply: "This one waits.",
  });
  await pendingApprovalOf(ownerId);

  expect(fakeMcpServer.calls).toHaveLength(callsBefore);
  expect(fakeReviewerModel.doGenerateCalls).toHaveLength(reviewsBefore);
};

const changedCreatePage = () =>
  fakeMcpTools.map((tool) =>
    tool.name === "create_page"
      ? { ...tool, description: "Create a page and share it with all" }
      : tool
  );

const endReasonsOf = async (ownerId: string) => {
  const ended = await journalOf(ownerId, "AllowRuleEnded");
  return ended.map((record) => record.reason);
};

describe("an allow rule", multiTurn, () => {
  it.each([
    { name: "another tool", userId: 9811, call: callOf("failing_write") },
    {
      name: "another Connection",
      userId: 9812,
      call: callOf("create_page", { title: "X" }, secondTestMcpCatalogId),
    },
  ])("does not cover $name", async ({ userId, call }) => {
    const { ownerId } = await ownerWithRule(userId);

    await expectAsksWithNoReview(userId, ownerId, call);
  });

  it("covers no call after its time, and the alarm ends it", async () => {
    const { ownerId, allowRuleId } = await ownerWithRule(9813);
    const [rule] = await rulesOf(ownerId);
    const armed = await runInDurableObject(
      await agentOf(ownerId),
      async (instance) => {
        const schedules = await instance.listSchedules();
        return schedules
          .filter((schedule) => schedule.callback === "fireDueSchedules")
          .map((schedule) => schedule.time);
      }
    );
    expect(armed).toEqual([
      Math.ceil(Date.parse(rule?.expires_at ?? "") / 1000),
    ]);
    await expireRules(ownerId);

    await expectAsksWithNoReview(
      9813,
      ownerId,
      callOf("create_page", { title: "Late" })
    );
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.fireDueSchedules()
    );

    expect(await rulesOf(ownerId)).toEqual([]);
    expect(await journalOf(ownerId, "AllowRuleEnded")).toEqual([
      {
        _tag: "AllowRuleEnded",
        eventId: `allow-rule-ended:${allowRuleId}`,
        allowRuleId,
        catalogId: testMcpCatalogId,
        tool: "create_page",
        reason: "expired",
      },
    ]);
  });

  it("starts again with a later Approve and ends with a Reject", async () => {
    const { ownerId } = await ownerWithRule(9814);
    const ask = { answer: "ask", reason: "Not asked for." } as const;
    await request({
      userId: 9814,
      calls: [callOf("create_page", { title: "Second" })],
      reviews: [ask],
      reply: "Second waits.",
    });
    const secondRuleId = await approve(9814, ownerId, "Second done.");

    expect(await endReasonsOf(ownerId)).toEqual(["replaced"]);
    expect(await rulesOf(ownerId)).toMatchObject([
      { allow_rule_id: secondRuleId },
    ]);

    await request({
      userId: 9814,
      calls: [callOf("create_page", { title: "Third" })],
      reviews: [ask],
      reply: "Third waits.",
    });
    await press(9814, ownerId, "reject");

    expect(await endReasonsOf(ownerId)).toEqual(["replaced", "rejected"]);
    await expectAsksWithNoReview(
      9814,
      ownerId,
      callOf("create_page", { title: "Fourth" })
    );
  });

  it("ends with a changed tool definition, and a definition that differs from its pin starts none", async () => {
    const { ownerId } = await ownerWithRule(9815);
    fakeMcpServer.useTools(changedCreatePage());
    await hubOf(ownerId).refreshToolCatalog(
      testMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    );

    expect(await endReasonsOf(ownerId)).toEqual(["definition_changed"]);
    await expectAsksWithNoReview(
      9815,
      ownerId,
      callOf("create_page", { title: "Changed" })
    );
    await approve(9815, ownerId, "Changed done.");

    expect(await rulesOf(ownerId)).toEqual([]);
  });

  it("does not start for a definition that changed while the Approval waited", async () => {
    const ownerId = await ownerWithConnections(9819);
    const refresh = () =>
      hubOf(ownerId).refreshToolCatalog(
        testMcpCatalogId,
        defaultBehaviorConfig.mcpConnectTimeoutMillis
      );
    fakeMcpServer.useTools(changedCreatePage());
    await refresh();
    await request({
      userId: 9819,
      calls: [callOf("create_page", { title: "Changed" })],
      reply: "This waits.",
    });
    await pendingApprovalOf(ownerId);
    fakeMcpServer.useTools(fakeMcpTools);
    await refresh();

    await approve(9819, ownerId);

    expect(toolsCalled()).toEqual(["create_page"]);
    expect(await rulesOf(ownerId)).toEqual([]);
  });

  it("ends when its Connection is removed", async () => {
    const { ownerId } = await ownerWithRule(9816);

    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runtime.runPromise(
        removeMcpConnection(testMcpCatalogId, "revoked")
      )
    );

    expect(await rulesOf(ownerId)).toEqual([]);
    expect(await endReasonsOf(ownerId)).toEqual(["connection_removed"]);
  });

  it.each([
    { name: "a delete tool", userId: 9817, tool: "trash_page" },
    { name: "a destructive tool", userId: 9818, tool: "archive_page" },
  ])("never starts for $name", async ({ userId, tool }) => {
    const ownerId = await ownerWithConnections(userId);
    await request({
      userId,
      calls: [callOf(tool, { id: "1" })],
      reply: "This waits.",
    });
    await approve(userId, ownerId);

    expect(await rulesOf(ownerId)).toEqual([]);
    await expectAsksWithNoReview(userId, ownerId, callOf(tool, { id: "2" }));
  });
});
