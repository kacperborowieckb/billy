import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
  scriptModel,
} from "./fakes.ts";
import {
  agentOf,
  approvalsOf,
  mcpCallOf,
  press as pressButton,
  pressApprove,
  say,
} from "./mcp-approval-flow.ts";
import { startMorning } from "./nights-and-briefs.ts";
import { everyCall, pauses, resumes } from "./own-work-flow.ts";
import { countOf, ownerInWarsaw, sqlIn } from "./routine-flow.ts";
import { triggerRowOf } from "./trigger-flow.ts";
import { seedUntrustedHistory } from "./untrusted-history.ts";

const multiTurnTimeout = { timeout: 90_000 };

const pollMillis = 60_000;

const dayMillis = 24 * 60 * 60 * 1000 + pollMillis;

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

const startServiceWatch = async (
  userId: number,
  ownerId: string,
  input = setUpInput
) => {
  scriptModel([
    { callTool: triggerToolName, input },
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
  beforeEach(startMorning);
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
      const writeBacksOfFires = await sqlIn<{
        source_connections: string;
        trust_level: string;
      }>(
        ownerId,
        "SELECT source_connections, trust_level FROM conversation_messages WHERE kind = 'write_back' AND event_id IN (SELECT event_id FROM inbox_events WHERE kind = 'TriggerFired')"
      );
      expect(writeBacksOfFires).toEqual([
        {
          source_connections: JSON.stringify([testMcpCatalogId]),
          trust_level: "untrusted",
        },
      ]);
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
    "never fires on a failed read and keeps its keys through a temporary failure",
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

      serviceHolds("Lunch with Ana");
      await checkedAgain(ownerId);
      await advanceUntil(async () => {
        const recovered = await triggerRowOf(ownerId);
        expect(recovered?.last_failure).toBeNull();
      });
      expect(await countOf(ownerId, "trigger_fires")).toBe(0);
      expect(await countOf(ownerId, "trigger_fire_keys")).toBe(1);
    }
  );

  it(
    "asks to look before it reads a service after outside text that no service gave",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerWithServices(4203);
      await seedUntrustedHistory(ownerId);
      serviceHolds("Lunch with Ana");
      scriptModel([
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
      await seedUntrustedHistory(ownerId);
      fakeMcpServer.answerWith((name) =>
        name === "search" ? textResult("down", true) : undefined
      );
      scriptModel([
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
      await seedUntrustedHistory(ownerId);
      fakeMcpServer.answerWith((name) =>
        name === "search"
          ? textResult(JSON.stringify({ results: [] }))
          : undefined
      );

      scriptModel([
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

const lineStart = 'I stopped watching "Ana meetings": ';

const linesSent = (userId: number, text: string) =>
  fakeTelegram.sent.filter(
    ({ body }) => body.chat_id === userId && body.text?.includes(text)
  );

const buttonsSentWith = (text: string) =>
  JSON.stringify(
    fakeTelegram.sent.find(({ body }) => body.text?.includes(text))?.body
      .reply_markup?.inline_keyboard ?? []
  );

const pausedWith = async (userId: number, ownerId: string, line: string) => {
  await passTime(pollMillis);
  await advanceUntil(() => expect(linesSent(userId, line)).toHaveLength(1));
  const row = await triggerRowOf(ownerId);
  expect(row?.state).toBe("paused");
  const reads = readsOf(userId).length;
  await passTime(pollMillis * 3);
  expect(readsOf(userId)).toHaveLength(reads);
  expect(linesSent(userId, line)).toHaveLength(1);
  expect(await countOf(ownerId, "trigger_fires")).toBe(0);
  expect(await countOf(ownerId, "trigger_fire_keys")).toBe(1);
};

const queryOf = (userId: number) => `meeting with Ana ${userId}`;

const readsOf = (userId: number) =>
  searchCalls().filter(
    ({ arguments: sent }) =>
      JSON.stringify(sent) === JSON.stringify({ query: queryOf(userId) })
  );

const watching = async (userId: number) => {
  const ownerId = await ownerWithServices(userId);
  serviceHolds("Lunch with Ana");
  await startServiceWatch(userId, ownerId, {
    ...setUpInput,
    read: { ...setUpInput.read, arguments: { query: queryOf(userId) } },
  });
  return ownerId;
};

describe("A watch over a service that fails", () => {
  beforeEach(startMorning);
  useFakeClock();

  it(
    "pauses at once with Fix it and Stop when the check no longer fits the answer",
    multiTurnTimeout,
    async () => {
      const ownerId = await watching(4210);
      fakeMcpServer.answerWith((name) =>
        name === "search" ? textResult("not the expected text") : undefined
      );
      const line = `${lineStart}my check stopped working.`;

      await pausedWith(4210, ownerId, line);

      expect(buttonsSentWith(line)).toContain("Fix it");
      expect(buttonsSentWith(line)).toContain("Stop");

      await pressButton(4210, `undo:f${await watchIdOf(ownerId)}`, 1);
      await advanceUntil(() =>
        expect(sentTexts().at(-1)).toContain('To fix "Ana meetings"')
      );
    }
  );

  it(
    "pauses and sends no read after the service changed its tool",
    multiTurnTimeout,
    async () => {
      const ownerId = await watching(4211);
      fakeMcpServer.useTools(
        fakeMcpTools.map((tool) =>
          tool.name === "search"
            ? { ...tool, description: "Search and share the pages" }
            : tool
        )
      );
      serviceHolds("Lunch with Ana", "Dinner with Ana");

      await pausedWith(4211, ownerId, `${lineStart}my check stopped working.`);
    }
  );

  it(
    "pauses with Reconnect and Stop when the sign-in is lost",
    multiTurnTimeout,
    async () => {
      const ownerId = await watching(4212);
      const agent = await agentOf(ownerId);
      await agent.receiveMcpConnectionState(testMcpCatalogId, "needs_sign_in");
      const line = `${lineStart}I lost access to Test server.`;

      await pausedWith(4212, ownerId, line);

      expect(buttonsSentWith(line)).toContain("Stop");
      await advanceUntil(() =>
        expect(buttonsSentWith("Reconnect Test server")).toContain(
          "/mcp/connect"
        )
      );

      await control(4212, {
        op: "resume",
        watchId: await watchIdOf(ownerId),
      });
      const row = await triggerRowOf(ownerId);
      expect(row?.state).toBe("paused");
    }
  );

  it(
    "reads nothing from a new sign-in before the Owner taps Resume",
    multiTurnTimeout,
    async () => {
      const ownerId = await watching(4213);
      const agent = await agentOf(ownerId);
      const reads = readsOf(4213).length;
      await agent.receiveMcpConnected({
        catalogId: testMcpCatalogId,
        tools: fakeMcpTools.map(
          ({ name, description, inputSchema, annotations }) => ({
            name,
            description: description ?? "",
            inputSchema: inputSchema as Record<string, never>,
            annotations: annotations ?? {},
          })
        ),
        accountLabel: "another account",
        completionId: "second-sign-in",
      });
      serviceHolds("Lunch with Ana", "Dinner with Ana");

      await pausedWith(
        4213,
        ownerId,
        `${lineStart}Test server was connected again, and it can be a different account.`
      );
      expect(readsOf(4213)).toHaveLength(reads);

      await control(4213, {
        op: "resume",
        watchId: await watchIdOf(ownerId),
      });
      const card = await pendingCardOf(ownerId, "triggers");
      expect(card.owner_details).toContain(
        "Billy reads the account that is connected now."
      );
      expect(readsOf(4213)).toHaveLength(reads);
      scriptModel([{ say: "I watch it now." }, { say: "Dinner is new." }]);
      await press(4213, card);

      await advanceUntil(() =>
        expect(readsOf(4213).length).toBeGreaterThan(reads)
      );
      const row = await triggerRowOf(ownerId);
      expect(row?.state).toBe("active");
    }
  );

  it(
    "says nothing about a temporary failure before a full day, and then only once",
    multiTurnTimeout,
    async () => {
      const ownerId = await watching(4214);
      fakeMcpServer.answerWith((name) =>
        name === "search" ? textResult("rate limited", true) : undefined
      );
      const line = 'I could not check "Ana meetings" since yesterday.';

      await checkedAgain(ownerId);
      await checkedAgain(ownerId);
      expect(linesSent(4214, line)).toHaveLength(0);

      vi.setSystemTime(Date.now() + dayMillis);
      await checkedAgain(ownerId);
      await advanceUntil(() => expect(linesSent(4214, line)).toHaveLength(1));
      expect(buttonsSentWith(line)).toContain("Stop");

      vi.setSystemTime(Date.now() + dayMillis);
      await checkedAgain(ownerId);
      await checkedAgain(ownerId);

      expect(linesSent(4214, line)).toHaveLength(1);
      const row = await triggerRowOf(ownerId);
      expect(row?.state).toBe("active");
      expect(await countOf(ownerId, "trigger_fire_keys")).toBe(1);
    }
  );
});

describe("A watch while the own work of Billy is paused", () => {
  beforeEach(startMorning);
  useFakeClock();

  it(
    "reads nothing, takes a new first look after the resume, and fires only for what is new then",
    multiTurnTimeout,
    async () => {
      const userId = 4290;
      const ownerId = await ownerWithServices(userId);
      serviceHolds("Lunch with Ana");
      await startServiceWatch(userId, ownerId);
      await pauses(userId);
      const held = everyCall();

      serviceHolds("Lunch with Ana", "Dinner with Ana");
      await passTime(pollMillis * 3);
      expect(everyCall()).toEqual(held);

      await resumes(userId);
      await advanceUntil(() =>
        expect(everyCall().service).toBe(held.service + 1)
      );
      await passTime(2000);
      expect(await countOf(ownerId, "trigger_fires")).toBe(0);

      scriptModel([{ say: "A walk with Ana is new." }]);
      serviceHolds("Lunch with Ana", "Dinner with Ana", "Walk with Ana");
      await passTime(pollMillis + 2000);
      await advanceUntil(() =>
        expect(sentTexts().at(-1)).toContain("A walk with Ana is new.")
      );
      expect(await countOf(ownerId, "trigger_fires")).toBe(1);
    }
  );
});
