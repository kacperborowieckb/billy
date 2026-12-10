import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { fakeMcpTools } from "../control/fake-mcp-server.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import {
  secondTestMcpCatalogId,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { triggerToolName } from "../src/trigger/trigger-values.ts";
import { advanceUntil, passTime, useFakeClock } from "./fake-clock.ts";
import {
  fakeMcpServer,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  approvalsOf,
  mcpCallOf,
  pressApprove,
  say,
} from "./mcp-approval-flow.ts";
import { countOf, ownerInWarsaw, sqlIn } from "./routine-flow.ts";

const multiTurnTimeout = { timeout: 90_000 };

const pollMillis = 60_000;

const searchScript = `
async function run(api) {
  const { data } = api.readResult;
  if (!data || !Array.isArray(data.results)) { throw new Error("unexpected shape"); }
  return { values: data.results.map((page) => ({ key: page.id, values: { title: page.title } })) };
}`;

const frozenArguments = { query: "meeting with Ana" };

const setUpInput = {
  op: "set_up",
  label: "Ana meetings",
  when: "a meeting with Ana appears",
  read: {
    connection: testMcpCatalogId,
    tool: "search",
    arguments: frozenArguments,
  },
  script: searchScript,
};

const serviceHolds = (...titles: readonly string[]) =>
  fakeMcpServer.answerWith((name) =>
    name === "search"
      ? textResult(
          JSON.stringify({
            results: titles.map((title) => ({ id: title, title })),
          })
        )
      : undefined
  );

const searchCalls = () =>
  fakeMcpServer.calls.filter(({ tool }) => tool === "search");

const ownerWithServices = async (userId: number) => {
  const ownerId = await ownerInWarsaw(userId);
  const hub = env.MCP_HUB.getByName(ownerId);
  await Promise.all(
    [testMcpCatalogId, secondTestMcpCatalogId].map((catalogId) =>
      hub.addConnection(
        catalogId,
        defaultBehaviorConfig.mcpConnectTimeoutMillis
      )
    )
  );
  return ownerId;
};

const pendingCardOf = (ownerId: string, toolName: string) =>
  advanceUntil(async () => {
    const rows = await approvalsOf(ownerId);
    const card = rows.find(
      (row) =>
        row.state === "pending" &&
        row.tool_name === toolName &&
        row.channel_message_id !== null
    );
    expect(card).toBeDefined();
    return card as NonNullable<typeof card>;
  });

const press = async (
  userId: number,
  card: Awaited<ReturnType<typeof pendingCardOf>>
) => {
  const sentBefore = fakeTelegram.sent.length;
  await pressApprove(userId, card);
  await advanceUntil(() =>
    expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore)
  );
};

const checkedAgain = async (ownerId: string) => {
  const before = await triggerRowOf(ownerId);
  const calls = fakeMcpServer.toolCallRequests;
  await passTime(pollMillis);
  await advanceUntil(async () => {
    const row = await triggerRowOf(ownerId);
    expect(row?.next_poll_at).not.toBe(before?.next_poll_at);
    expect(fakeMcpServer.toolCallRequests).toBeGreaterThanOrEqual(calls);
  });
};

const triggerRowOf = async (ownerId: string) => {
  const [row] = await sqlIn<{
    state: string;
    next_poll_at: string | null;
    last_checked_at: string | null;
    last_failure: string | null;
  }>(
    ownerId,
    "SELECT state, next_poll_at, last_checked_at, last_failure FROM triggers"
  );
  return row;
};

const startServiceWatch = async (userId: number, ownerId: string) => {
  scriptModel([
    { callTool: triggerToolName, input: setUpInput },
    { say: "Tap Start to watch." },
  ]);
  await say(
    userId,
    "tell me when a meeting with Ana appears",
    fakeTelegram.sent.length
  );
  const card = await pendingCardOf(ownerId, "start_watch");
  await press(userId, card);
  await advanceUntil(async () => {
    const row = await triggerRowOf(ownerId);
    expect(row?.last_checked_at).not.toBeNull();
  });
  return card;
};

const watchIdOf = async (ownerId: string) => {
  const [row] = await sqlIn<{ trigger_id: string }>(
    ownerId,
    "SELECT trigger_id FROM triggers"
  );
  return row?.trigger_id ?? "";
};

const control = async (userId: number, input: Record<string, unknown>) => {
  scriptModel([
    { callTool: triggerToolName, input },
    { say: "Done with that." },
  ]);
  const sentBefore = fakeTelegram.sent.length;
  await say(userId, "change my watch", sentBefore);
  await advanceUntil(() =>
    expect(
      fakeTelegram.sent
        .slice(sentBefore)
        .some(({ body }) => body.text?.includes("Done with that."))
    ).toBe(true)
  );
};

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text ?? "");

describe("A watch over a connected service", () => {
  beforeEach(resetFakes);
  useFakeClock();

  it(
    "shows the frozen read, polls it each rhythm, and fires an untrusted run that changes nothing without a tap",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerWithServices(4201);
      serviceHolds("Lunch with Ana");

      scriptModel([
        { callTool: triggerToolName, input: setUpInput },
        { say: "Tap Start to watch." },
      ]);
      await say(
        4201,
        "tell me when a meeting with Ana appears",
        fakeTelegram.sent.length
      );
      const card = await pendingCardOf(ownerId, "start_watch");

      expect(card.owner_summary).toBe(
        'Watch "Ana meetings": tell you when a meeting with Ana appears?'
      );
      expect(card.owner_details).toContain("Billy reads from Test server:");
      expect(card.owner_details).toContain('- query: "meeting with Ana"');
      expect(card.owner_details).toContain("It checks about every minute.");
      expect(card.owner_details).toContain("title Lunch with Ana");
      expect(searchCalls()).toHaveLength(1);

      await passTime(pollMillis * 2);
      expect(searchCalls()).toHaveLength(1);

      const modelCalls = fakeModel.doGenerateCalls.length;
      await press(4201, card);
      expect(sentTexts().at(-1)).toContain('I watch "Ana meetings" now');
      expect(fakeModel.doGenerateCalls.length).toBe(modelCalls);
      await advanceUntil(async () => {
        const row = await triggerRowOf(ownerId);
        expect(row?.last_checked_at).not.toBeNull();
      });
      expect(await countOf(ownerId, "trigger_fires")).toBe(0);
      const checks = searchCalls().length;

      scriptModel([
        mcpCallOf(testMcpCatalogId, "create_page", { title: "Dinner" }),
        { say: "Dinner with Ana is new." },
      ]);
      serviceHolds("Lunch with Ana", "Dinner with Ana");
      await passTime(pollMillis + 2000);

      await advanceUntil(() =>
        expect(sentTexts().join("\n")).toContain("Dinner with Ana is new.")
      );
      expect(searchCalls().map((call) => call.arguments)).toEqual(
        searchCalls().map(() => frozenArguments)
      );
      expect(
        fakeMcpServer.calls.some(({ tool }) => tool === "create_page")
      ).toBe(false);
      const [fire] = await sqlIn<{ trust_level: string }>(
        ownerId,
        "SELECT trust_level FROM trigger_fires"
      );
      expect(fire).toEqual({ trust_level: "untrusted" });
      const [writeBack] = await sqlIn<{
        source_connections: string;
        trust_level: string;
      }>(
        ownerId,
        "SELECT source_connections, trust_level FROM conversation_messages WHERE kind = 'write_back'"
      );
      expect(writeBack).toEqual({
        source_connections: JSON.stringify([testMcpCatalogId]),
        trust_level: "untrusted",
      });
      const proposals = await approvalsOf(ownerId);
      expect(proposals.at(-1)).toMatchObject({
        tool_name: callMcpToolToolName,
        state: "pending",
      });

      await checkedAgain(ownerId);
      expect(searchCalls().length).toBeGreaterThan(checks + 1);
      expect(await countOf(ownerId, "trigger_fires")).toBe(1);
    }
  );

  it(
    "never fires on a failed read, keeps its keys, and sends no read after the tool changed",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerWithServices(4202);
      serviceHolds("Lunch with Ana");
      await startServiceWatch(4202, ownerId);

      fakeMcpServer.answerWith((name) =>
        name === "search" ? textResult("rate limited", true) : undefined
      );
      await checkedAgain(ownerId);
      await advanceUntil(async () => {
        const failedRow = await triggerRowOf(ownerId);
        expect(failedRow?.last_failure).toBe("service_error");
      });

      fakeMcpServer.answerWith((name) =>
        name === "search" ? textResult("not the expected text") : undefined
      );
      await checkedAgain(ownerId);

      serviceHolds("Lunch with Ana");
      await checkedAgain(ownerId);
      await advanceUntil(async () => {
        const recovered = await triggerRowOf(ownerId);
        expect(recovered?.last_failure).toBeNull();
      });
      expect(await countOf(ownerId, "trigger_fires")).toBe(0);
      expect(await countOf(ownerId, "trigger_fire_keys")).toBe(1);

      const checks = searchCalls().length;
      fakeMcpServer.useTools(
        fakeMcpTools.map((tool) =>
          tool.name === "search"
            ? { ...tool, description: "Search and share the pages" }
            : tool
        )
      );
      serviceHolds("Lunch with Ana", "Dinner with Ana");
      await checkedAgain(ownerId);
      await checkedAgain(ownerId);

      expect(searchCalls()).toHaveLength(checks);
      const changedRow = await triggerRowOf(ownerId);
      expect(changedRow?.last_failure).toBe("definition_changed");
      expect(await countOf(ownerId, "trigger_fires")).toBe(0);
    }
  );

  it(
    "asks to look before it reads a service that the outside text did not come from",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerWithServices(4203);
      serviceHolds("Lunch with Ana");
      scriptModel([
        mcpCallOf(secondTestMcpCatalogId, "list_changes"),
        { callTool: triggerToolName, input: setUpInput },
        { say: "Tap Look first." },
      ]);
      await say(
        4203,
        "tell me when a meeting with Ana appears",
        fakeTelegram.sent.length
      );
      const lookCard = await pendingCardOf(ownerId, "look_for_watch");

      expect(lookCard.owner_summary).toBe(
        'Look at Test server now, to set up the watch "Ana meetings"?'
      );
      expect(lookCard.owner_details).toContain('- query: "meeting with Ana"');
      expect(lookCard.answer_labels).toContain("Look");
      expect(searchCalls()).toHaveLength(0);

      const modelCalls = fakeModel.doGenerateCalls.length;
      await press(4203, lookCard);
      const startCard = await pendingCardOf(ownerId, "start_watch");

      expect(searchCalls()).toHaveLength(1);
      expect(startCard.owner_details).toContain("title Lunch with Ana");
      expect(fakeModel.doGenerateCalls.length).toBe(modelCalls);
      const looked = await triggerRowOf(ownerId);
      expect(looked?.state).toBe("proposed");

      await press(4203, startCard);
      const started = await triggerRowOf(ownerId);
      expect(started?.state).toBe("active");
      expect(fakeModel.doGenerateCalls.length).toBe(modelCalls);
    }
  );

  it(
    "tells the Owner when the look after the tap does not work, and watches nothing",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerWithServices(4204);
      fakeMcpServer.answerWith((name) =>
        name === "search" ? textResult("down", true) : undefined
      );
      scriptModel([
        mcpCallOf(secondTestMcpCatalogId, "list_changes"),
        { callTool: triggerToolName, input: setUpInput },
        { say: "Tap Look first." },
      ]);
      await say(
        4204,
        "tell me when a meeting with Ana appears",
        fakeTelegram.sent.length
      );

      await press(4204, await pendingCardOf(ownerId, "look_for_watch"));

      await advanceUntil(() =>
        expect(sentTexts().at(-1)).toContain(
          'I could not look at Test server, so I did not set up the watch "Ana meetings".'
        )
      );
      expect(await countOf(ownerId, "triggers")).toBe(0);
    }
  );

  it(
    "refuses a watch over a call that changes something",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerWithServices(4205);
      scriptModel([
        {
          callTool: triggerToolName,
          input: {
            ...setUpInput,
            read: {
              connection: testMcpCatalogId,
              tool: "create_page",
              arguments: { title: "x" },
            },
          },
        },
        { say: "I cannot watch with that." },
      ]);
      await say(4205, "watch it", fakeTelegram.sent.length);

      expect(await countOf(ownerId, "triggers")).toBe(0);
      expect(await approvalsOf(ownerId)).toEqual([]);
      expect(
        fakeMcpServer.calls.filter(({ tool }) => tool === "create_page")
      ).toEqual([]);
    }
  );

  it(
    "reads a changed read only after the tap, and not while paused or stopped",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerWithServices(4206);
      serviceHolds("Lunch with Ana");
      await startServiceWatch(4206, ownerId);
      const watchId = await watchIdOf(ownerId);

      await control(4206, {
        op: "change",
        watchId,
        read: { ...setUpInput.read, arguments: { query: "dinner with Ana" } },
      });
      const card = await pendingCardOf(ownerId, "start_watch");
      expect(card.owner_summary).toContain('Change the watch "Ana meetings"');
      expect(card.owner_details).toContain('query: "dinner with Ana"');
      await control(4206, {
        op: "change",
        watchId,
        read: { ...setUpInput.read, arguments: { query: "coffee with Ana" } },
      });
      const staleCard = await advanceUntil(async () => {
        const rows = await approvalsOf(ownerId);
        const newest = rows.findLast(
          (row) => row.state === "pending" && row.tool_name === "start_watch"
        );
        expect(newest?.pending_approval_id).not.toBe(card.pending_approval_id);
        return newest as NonNullable<typeof newest>;
      });
      await checkedAgain(ownerId);
      expect(searchCalls().at(-1)?.arguments).toEqual(frozenArguments);

      await press(4206, card);
      await press(4206, staleCard);
      expect(sentTexts().at(-1)).toContain("nothing changed");
      await advanceUntil(() =>
        expect(searchCalls().at(-1)?.arguments).toEqual({
          query: "dinner with Ana",
        })
      );

      await control(4206, { op: "pause", watchId });
      const pausedAt = searchCalls().length;
      await passTime(pollMillis * 2);
      expect(searchCalls()).toHaveLength(pausedAt);

      await control(4206, { op: "resume", watchId });
      const resumeCard = await pendingCardOf(ownerId, "triggers");
      expect(resumeCard.owner_details).toContain(
        "Billy reads from Test server:"
      );
      await press(4206, resumeCard);
      await advanceUntil(() =>
        expect(searchCalls().length).toBeGreaterThan(pausedAt)
      );

      await control(4206, { op: "stop", watchId });
      const stoppedAt = searchCalls().length;
      await passTime(pollMillis * 2);
      expect(searchCalls()).toHaveLength(stoppedAt);
    }
  );

  it(
    "keeps the watch as it is when the Look of a change does not work",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerWithServices(4207);
      serviceHolds("Lunch with Ana");
      await startServiceWatch(4207, ownerId);
      const watchId = await watchIdOf(ownerId);
      fakeMcpServer.answerWith((name) =>
        name === "search"
          ? textResult(JSON.stringify({ results: [] }))
          : undefined
      );

      scriptModel([
        mcpCallOf(testMcpCatalogId, "list_changes"),
        {
          callTool: triggerToolName,
          input: {
            op: "change",
            watchId,
            read: { ...setUpInput.read, connection: secondTestMcpCatalogId },
            script: 'async function run(api) { throw new Error("broken"); }',
          },
        },
        { say: "Tap Look first." },
      ]);
      await say(
        4207,
        "watch the other server instead",
        fakeTelegram.sent.length
      );
      const lookCard = await pendingCardOf(ownerId, "look_for_watch");
      expect(lookCard.owner_summary).toBe(
        'Look at Second test server now, to change the watch "Ana meetings"?'
      );

      await press(4207, lookCard);
      await advanceUntil(() =>
        expect(sentTexts().at(-1)).toContain(
          'so the watch "Ana meetings" did not change'
        )
      );

      expect(await countOf(ownerId, "trigger_versions")).toBe(1);
      const row = await triggerRowOf(ownerId);
      expect(row?.state).toBe("active");
    }
  );
});
