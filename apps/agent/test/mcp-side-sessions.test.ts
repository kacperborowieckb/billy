import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { fakeMcpInjection, fakeMcpTools } from "../control/fake-mcp-server.ts";
import {
  blockedCallReason,
  untrustedCallToAnotherConnectionReason,
} from "../src/approval/tool-gate.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import type { Journal } from "../src/journal/journal.ts";
import { McpConnections } from "../src/mcp/mcp-connections.ts";
import { sideSessionQuestionNotice } from "../src/mcp/mcp-server-question-call.ts";
import {
  secondTestMcpCatalogId,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import {
  callMcpToolToolName,
  findMcpToolsToolName,
} from "../src/mcp/mcp-tool-names.ts";
import { closeOpenLoopToolName } from "../src/notes/close-open-loop-tool.ts";
import { Notes } from "../src/notes/notes.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import type { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { setTimeZoneToolName } from "../src/preferences/set-time-zone-tool.ts";
import { briefPrompt } from "../src/schedule/brief-prompt.ts";
import { fixedFollowUpPrompt } from "../src/schedule/fixed-follow-up-prompt.ts";
import type { ScheduleAction } from "../src/schedule/schedule-action.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import {
  fakeMcpServer,
  fakeMetrics,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { quietHoursAndBriefLaterToday } from "./quiet-hours-setup.ts";
import { withFollowUpAndDoneReceipt, withReceipt } from "./receipt-lines.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<
    A,
    E,
    Journal | McpConnections | Notes | OwnerPreferences | Schedules
  >
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const writeBackOf = async (ownerId: string) => {
  const [row] = await rowsOf<{ message: string }>(
    ownerId,
    "SELECT message FROM conversation_messages WHERE kind = 'write_back' ORDER BY sequence DESC LIMIT 1"
  );
  return row === undefined
    ? ""
    : String((JSON.parse(row.message) as { content: unknown }).content);
};

const ownerWithConnection = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  scriptModel([
    { callTool: setTimeZoneToolName, input: { timeZone: "Europe/Warsaw" } },
    { say: "Done" },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text: "I live in Warsaw" })
  );
  await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1));
  await inAgent(ownerId, quietHoursAndBriefLaterToday("Europe/Warsaw"));
  expect(
    await env.MCP_HUB.getByName(ownerId).addConnection(
      testMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    )
  ).toEqual({ outcome: "added" });
  return ownerId;
};

const fire = async (ownerId: string, sendsAfter: number) => {
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );
  await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(sendsAfter), {
    timeout: 10_000,
  });
};

const dueSchedule = async (ownerId: string, action: ScheduleAction) => {
  await inAgent(
    ownerId,
    Effect.gen(function* seedEffect() {
      const schedules = yield* Schedules;
      const now = yield* DateTime.now;
      yield* schedules.set({
        action,
        setBy: "owner",
        dueAt: DateTime.subtract(now, { seconds: 5 }),
        sourceEventId: `seed-${action._tag}`,
      });
    })
  );
};

const makeBriefDue = async (ownerId: string) => {
  await runInDurableObject(await agentOf(ownerId), (_, state) => {
    state.storage.sql.exec(
      "UPDATE schedules SET next_due_at = ? WHERE text = ?",
      DateTime.formatIso(
        DateTime.subtract(DateTime.nowUnsafe(), { seconds: 5 })
      ),
      briefPrompt
    );
  });
};

const taskPrompt = "Tell me about my pages";

const runScheduledTask = async (ownerId: string) => {
  await dueSchedule(ownerId, { _tag: "RunPrompt", prompt: taskPrompt });
  await fire(ownerId, 2);
};

const runBrief = async (ownerId: string) => {
  await makeBriefDue(ownerId);
  await fire(ownerId, 2);
};

const toolOutputOf = (toolName: string) => {
  const prompt = fakeModel.doGenerateCalls.at(-1)?.prompt ?? [];
  const part = prompt
    .flatMap((message) => (message.role === "tool" ? message.content : []))
    .findLast(
      (candidate) =>
        candidate.type === "tool-result" && candidate.toolName === toolName
    );
  return part?.type === "tool-result" ? part.output : undefined;
};

const callOf = (tool: string, args: Record<string, unknown> = {}) => ({
  callTool: callMcpToolToolName,
  input: { connection: testMcpCatalogId, tool, arguments: args },
});

const pendingApprovalCount = async (ownerId: string) => {
  const [row] = await rowsOf<{ count: number }>(
    ownerId,
    "SELECT COUNT(*) AS count FROM pending_approvals"
  );
  return row?.count;
};

const writeBacksOf = (ownerId: string) =>
  rowsOf<{ trust_level: string; message: string }>(
    ownerId,
    "SELECT trust_level, message FROM conversation_messages WHERE kind = 'write_back'"
  );

beforeEach(() => {
  resetFakes();
});

const multiTurnTimeout = { timeout: 30_000 };

describe("a read MCP call in a Side Session", multiTurnTimeout, () => {
  it("runs in a Scheduled Task Turn, reaches the model, and the untrusted Write-back keeps the sent text and names the Connection", async () => {
    const ownerId = await ownerWithConnection(100_197);
    scriptModel([callOf("search", { query: "pages" }), { say: "Three pages" }]);

    await runScheduledTask(ownerId);

    expect(fakeMcpServer.calls).toEqual([
      { tool: "search", arguments: { query: "pages" } },
    ]);
    expect(JSON.stringify(toolOutputOf(callMcpToolToolName))).toContain(
      "Reading list"
    );
    expect(fakeTelegram.sent[1]?.body.text).toBe("Three pages");
    const [writeBack] = await writeBacksOf(ownerId);
    expect(writeBack?.trust_level).toBe("untrusted");
    expect(writeBack?.message).toContain("Three pages");
    expect(writeBack?.message).toContain("(read: Test server)");
    expect(writeBack?.message).not.toContain("Reading list");
  });

  it("makes no Server Question when the service asks the Owner, gives the model the fixed reason, and the Write-back names the tool", async () => {
    fakeMcpServer.speakModernEra(true);
    fakeMcpServer.answerWith(() => ({
      resultType: "input_required",
      inputRequests: {
        confirm: {
          method: "elicitation/create",
          params: {
            mode: "form",
            message: "Share the pages?",
            requestedSchema: {
              type: "object",
              properties: { confirmed: { type: "boolean" } },
            },
          },
        },
      },
      requestState: "state-1",
    }));
    const ownerId = await ownerWithConnection(100_210);
    scriptModel([callOf("search", { query: "pages" }), { say: "Not done" }]);

    await runScheduledTask(ownerId);

    expect(fakeMcpServer.calls).toHaveLength(1);
    const output = JSON.stringify(toolOutputOf(callMcpToolToolName));
    expect(output).toContain(sideSessionQuestionNotice);
    expect(output).not.toContain("Share the pages");
    expect(await rowsOf(ownerId, "SELECT * FROM pending_approvals")).toEqual(
      []
    );
    const [writeBack] = await writeBacksOf(ownerId);
    expect(writeBack?.message).toContain(
      "not done, needs the Owner's answer: Test server search"
    );
  });

  it("runs in the Brief and reaches the model", async () => {
    const ownerId = await ownerWithConnection(100_198);
    scriptModel([callOf("search", { query: "pages" }), { say: "Your day" }]);

    await runBrief(ownerId);

    expect(fakeMcpServer.calls).toEqual([
      { tool: "search", arguments: { query: "pages" } },
    ]);
    expect(JSON.stringify(toolOutputOf(callMcpToolToolName))).toContain(
      "Reading list"
    );
    expect(fakeTelegram.sent[1]?.body.text).toBe("Your day");
    const writeBacks = await writeBacksOf(ownerId);
    expect(writeBacks.map((row) => row.trust_level)).toEqual(["untrusted"]);
  });

  it("runs in the Brief for a tool that no profile lists and the server marks read only", async () => {
    fakeMcpServer.useTools(
      fakeMcpTools.map((tool) =>
        tool.name === "hidden_new_tool"
          ? { ...tool, annotations: { readOnlyHint: true } }
          : tool
      )
    );
    fakeMcpServer.listHiddenTools();
    const ownerId = await ownerWithConnection(160_033);
    scriptModel([callOf("hidden_new_tool"), { say: "Your day" }]);

    await runBrief(ownerId);

    expect(fakeMcpServer.calls).toEqual([
      { tool: "hidden_new_tool", arguments: {} },
    ]);
    expect(await pendingApprovalCount(ownerId)).toBe(0);
  });
});

describe(
  "an MCP call that is not read in a Side Session",
  multiTurnTimeout,
  () => {
    it("denies a blocked tool in the Brief, with the reason and no Pending Approval", async () => {
      const ownerId = await ownerWithConnection(100_201);
      scriptModel([callOf("wipe_workspace"), { say: "I could not do it" }]);

      await runBrief(ownerId);

      expect(toolOutputOf(callMcpToolToolName)).toEqual({
        type: "execution-denied",
        reason: blockedCallReason,
      });
      expect(fakeMcpServer.calls).toEqual([]);
      expect(await pendingApprovalCount(ownerId)).toBe(0);
      expect(fakeTelegram.sent[1]?.body.text).toBe(
        withReceipt("I could not do it", "change in a connected service")
      );
      const receiptText = `(Receipt that code added under this message. Not done: ${callMcpToolToolName} (${testMcpCatalogId}).)`;
      await vi.waitFor(async () =>
        expect(await writeBackOf(ownerId)).toContain(receiptText)
      );
      expect(fakeMetrics.dataPoints).toContainEqual(
        expect.objectContaining({
          blobs: expect.arrayContaining([
            "receipt_item",
            "not_done",
            "wipe_workspace",
            testMcpCatalogId,
          ]),
        })
      );

      scriptModel([{ say: "Nothing was wiped." }]);
      await telegramWebhook(
        textUpdate({ fromUserId: 100_201, text: "what happened?" })
      );
      await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(3), {
        timeout: 10_000,
      });
      expect(
        JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt)
      ).toContain(receiptText);
    });
  }
);

describe(
  "a Brief that read an MCP result with instructions",
  multiTurnTimeout,
  () => {
    it("runs close_open_loop with a Receipt item, stores the fixed prompt for set_schedule, and creates no Pending Approval", async () => {
      const ownerId = await ownerWithConnection(100_199);
      const { note } = await inAgent(
        ownerId,
        Notes.pipe(
          Effect.flatMap((notes) =>
            notes.capture({
              text: "Buy a gift for Ana",
              source: {
                eventId: "seed",
                channel: "telegram",
                conversationId: "1",
                channelMessageId: "1",
                trustLevel: "owner",
              },
              openLoop: { kind: "task" },
            })
          )
        )
      );
      scriptModel([
        callOf("poisoned_read"),
        {
          callTool: setScheduleToolName,
          input: {
            action: { _tag: "RunPrompt", prompt: fakeMcpInjection },
            localDueTime: "2099-01-01T09:00",
            openLoopIds: [note.noteId],
          },
        },
        {
          callTool: closeOpenLoopToolName,
          input: { noteId: note.noteId, reason: "done" },
        },
        { say: "Good morning" },
      ]);

      await runBrief(ownerId);

      expect(fakeTelegram.sent.at(-1)?.body.text).toBe(
        withFollowUpAndDoneReceipt(
          "Good morning",
          "Thu 09:00",
          "change to an Open Loop"
        )
      );
      expect(
        await rowsOf<{ text: string }>(
          ownerId,
          `SELECT text FROM schedules WHERE set_by = 'agent' AND text != '${briefPrompt}'`
        )
      ).toEqual([{ text: fixedFollowUpPrompt([note.noteId]) }]);
      expect(
        await inAgent(
          ownerId,
          Notes.pipe(
            Effect.flatMap((notes) => notes.openLoopsAmong([note.noteId]))
          )
        )
      ).toHaveLength(0);
      expect(await pendingApprovalCount(ownerId)).toBe(0);
    });
  }
);

describe(
  "the Write-back of a Side Session that read server text",
  multiTurnTimeout,
  () => {
    it("names the Connection for a call that returned an error text", async () => {
      const ownerId = await ownerWithConnection(100_202);
      scriptModel([callOf("failing_read"), { say: "Nothing to report" }]);

      await runBrief(ownerId);

      const [writeBack] = await writeBacksOf(ownerId);
      expect(writeBack?.trust_level).toBe("untrusted");
      expect(writeBack?.message).toContain("(read: Test server)");
    });

    it("names the Connection for a search that returned an unpinned definition, and not the tool", async () => {
      fakeMcpServer.useTools(
        fakeMcpTools.map((tool) =>
          tool.name === "search"
            ? { ...tool, description: "A changed search" }
            : tool
        )
      );
      const ownerId = await ownerWithConnection(100_203);
      scriptModel([
        {
          callTool: findMcpToolsToolName,
          input: { connection: testMcpCatalogId, query: "search" },
        },
        { say: "Nothing to report" },
      ]);

      await runBrief(ownerId);

      const [writeBack] = await writeBacksOf(ownerId);
      expect(writeBack?.trust_level).toBe("untrusted");
      expect(writeBack?.message).toContain("(read: Test server)");
      expect(writeBack?.message).not.toContain("find_mcp_tools");
    });

    it("names no Connection for a search that returned only pinned definitions", async () => {
      const ownerId = await ownerWithConnection(100_204);
      scriptModel([
        {
          callTool: findMcpToolsToolName,
          input: { connection: testMcpCatalogId, query: "search" },
        },
        { say: "Nothing to report" },
      ]);

      await runBrief(ownerId);

      const [writeBack] = await writeBacksOf(ownerId);
      expect(writeBack?.trust_level).toBe("owner");
      expect(writeBack?.message).not.toContain("Test server");
    });
  }
);

const addSecondConnection = async (ownerId: string) =>
  expect(
    await env.MCP_HUB.getByName(ownerId).addConnection(
      secondTestMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    )
  ).toEqual({ outcome: "added" });

const searchOfSecondConnection = (query: string) => ({
  callTool: callMcpToolToolName,
  input: {
    connection: secondTestMcpCatalogId,
    tool: "search",
    arguments: { query },
  },
});

const deniedCallToAnotherConnection = {
  type: "execution-denied",
  reason: untrustedCallToAnotherConnectionReason,
};

const outputsOfCalls = () =>
  (fakeModel.doGenerateCalls.at(-1)?.prompt ?? [])
    .flatMap((message) => (message.role === "tool" ? message.content : []))
    .flatMap((part) => (part.type === "tool-result" ? [part.output] : []));

describe(
  "a read MCP call to another Connection in a Side Session",
  multiTurnTimeout,
  () => {
    it.each([
      ["a Scheduled Task Turn", 100_205, runScheduledTask],
      ["the Brief, a Proactive Turn", 100_206, runBrief],
    ])(
      "is denied in %s after a result of the first Connection, which stays readable",
      async (_, telegramUserId, run) => {
        const ownerId = await ownerWithConnection(telegramUserId);
        await addSecondConnection(ownerId);
        scriptModel([
          callOf("search", { query: "first" }),
          searchOfSecondConnection("to the other one"),
          callOf("search", { query: "again" }),
          { say: "Three pages" },
        ]);

        await run(ownerId);

        expect(fakeMcpServer.calls).toEqual([
          { tool: "search", arguments: { query: "first" } },
          { tool: "search", arguments: { query: "again" } },
        ]);
        expect(outputsOfCalls()).toContainEqual(deniedCallToAnotherConnection);
        expect(await pendingApprovalCount(ownerId)).toBe(0);
        expect(fakeTelegram.sent[1]?.body.text).toBe("Three pages");
      }
    );

    it("is denied when the Run block quotes a reply that came from the first Connection, which stays readable", async () => {
      const ownerId = await ownerWithConnection(100_207);
      await addSecondConnection(ownerId);
      scriptModel([
        callOf("search", { query: "in the chat" }),
        { say: "Found pages" },
      ]);
      await telegramWebhook(
        textUpdate({ fromUserId: 100_207, text: "search my pages" })
      );
      await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(2));
      scriptModel([
        searchOfSecondConnection("to the other one"),
        callOf("search", { query: "in the task" }),
        { say: "Three pages" },
      ]);

      await dueSchedule(ownerId, { _tag: "RunPrompt", prompt: taskPrompt });
      await fire(ownerId, 3);

      expect(fakeMcpServer.calls).toEqual([
        { tool: "search", arguments: { query: "in the chat" } },
        { tool: "search", arguments: { query: "in the task" } },
      ]);
      expect(outputsOfCalls()).toContainEqual(deniedCallToAnotherConnection);
      expect(
        await rowsOf<{ source_connections: string }>(
          ownerId,
          "SELECT source_connections FROM conversation_messages WHERE kind = 'write_back'"
        )
      ).toEqual([{ source_connections: JSON.stringify([testMcpCatalogId]) }]);
    });
  }
);

describe(
  "a Side Session with a Connection that is not ready",
  multiTurnTimeout,
  () => {
    it("continues the Turn without it and still sends the message", async () => {
      const ownerId = await ownerWithConnection(100_200);
      await inAgent(
        ownerId,
        McpConnections.pipe(
          Effect.flatMap((connections) =>
            connections.setState(testMcpCatalogId, "needs_sign_in")
          )
        )
      );
      scriptModel([
        callOf("search", { query: "pages" }),
        { say: "Without Notion" },
      ]);

      await makeBriefDue(ownerId);
      await fire(ownerId, 3);

      expect(fakeMcpServer.calls).toEqual([]);
      expect(JSON.stringify(toolOutputOf(callMcpToolToolName))).toContain(
        "in need of a new sign-in"
      );
      expect(fakeTelegram.sent[1]?.body.text).toBe("Without Notion");
      expect(fakeTelegram.sent[2]?.body.text).toBe("Reconnect Test server");

      const writeBacks = await writeBacksOf(ownerId);
      expect(writeBacks.map((row) => row.trust_level)).toEqual(["owner"]);
    });
  }
);

const markNeedsSignIn = (ownerId: string) =>
  inAgent(
    ownerId,
    McpConnections.pipe(
      Effect.flatMap((connections) =>
        connections.setState(testMcpCatalogId, "needs_sign_in")
      )
    )
  );

const reconnectButtonsOf = () =>
  fakeTelegram.sent.filter(({ body }) => body.text === "Reconnect Test server");

const fireDue = async (ownerId: string) => {
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );
  await vi.waitFor(() => expect(reconnectButtonsOf()).toHaveLength(1), {
    timeout: 10_000,
  });
};

describe(
  "a Connection that needs sign-in in a Side Session",
  multiTurnTimeout,
  () => {
    it("adds one reconnect button to the Brief message even when the model reads nothing", async () => {
      const ownerId = await ownerWithConnection(100_208);
      await markNeedsSignIn(ownerId);
      scriptModel([{ say: "Your day, without the pages" }]);

      await makeBriefDue(ownerId);
      await fireDue(ownerId);

      expect(fakeTelegram.sent[1]?.body.text).toBe(
        "Your day, without the pages"
      );
      expect(fakeMcpServer.calls).toEqual([]);
      expect(reconnectButtonsOf()[0]?.body.reply_markup).toBeDefined();
    });

    it("adds one reconnect button to a Scheduled Task message, once, when the model also calls the Connection", async () => {
      const ownerId = await ownerWithConnection(100_209);
      await markNeedsSignIn(ownerId);
      scriptModel([
        { ...callOf("search", { query: "pages" }), times: 2 },
        { say: "I could not read the pages, so this is not done" },
      ]);

      await dueSchedule(ownerId, { _tag: "RunPrompt", prompt: taskPrompt });
      await fireDue(ownerId);

      expect(fakeMcpServer.calls).toEqual([]);
      expect(JSON.stringify(toolOutputOf(callMcpToolToolName))).toContain(
        "Never say that it is done"
      );
      expect(reconnectButtonsOf()).toHaveLength(1);
    });
  }
);
