import {
  abortAllDurableObjects,
  env,
  runInDurableObject,
} from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Journal } from "../src/journal/journal.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { markUntrustedContent } from "../src/notes/note.ts";
import { notesToolName } from "../src/notes/notes-tool-names.ts";
import { Notes } from "../src/notes/notes.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { removedFromTrace } from "../src/tracing/read-tool-trace.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import {
  webSearchEmptyNotice,
  webSearchFailedMessage,
} from "../src/web-search/search-web-tool.ts";
import {
  searchWebToolName,
  webSearchDestination,
} from "../src/web-search/web-search-names.ts";
import {
  fakeMcpServer,
  fakeMetrics,
  fakeModel,
  fakeTelegram,
  fakeWebSearch,
  holdModel,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import type { ScriptedModelStep } from "./fakes.ts";
import { logTextOf } from "./log-text.ts";
import {
  addOwner,
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<A, E, Journal | Notes | TurnTraces>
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

const approvalsOf = (ownerId: string) =>
  rowsOf<{
    pending_approval_id: string;
    tool_name: string;
    summary: string;
    state: string;
    channel_message_id: string;
  }>(ownerId, "SELECT * FROM pending_approvals ORDER BY position");

const rowSourcesOf = async (ownerId: string, query: string) => {
  const rows = await rowsOf<{ source_connections: string }>(ownerId, query);
  return rows.map((row) => JSON.parse(row.source_connections) as unknown);
};

const replySourcesOf = (ownerId: string) =>
  rowSourcesOf(
    ownerId,
    "SELECT source_connections FROM conversation_messages WHERE kind = 'reply' ORDER BY sequence"
  );

const turnProgressSourcesOf = (ownerId: string) =>
  rowSourcesOf(ownerId, "SELECT source_connections FROM turn_context_blocks");

const journalOf = (ownerId: string) =>
  inAgent(
    ownerId,
    Journal.pipe(
      Effect.flatMap((journal) => journal.read),
      Effect.map((entries) => entries.map(({ record }) => record))
    )
  );

const searchEntriesOf = async (ownerId: string) => {
  const records = await journalOf(ownerId);
  return records.filter((record) => record._tag === "WebSearched");
};

const searchUsageOf = (ownerId: string) =>
  rowsOf<{
    event_id: string;
    model_id: string | null;
    input_tokens: number | null;
    cost_usd: number;
  }>(
    ownerId,
    "SELECT event_id, model_id, input_tokens, cost_usd FROM model_usage WHERE task = 'web_search' ORDER BY sequence"
  );

const exaSearchCostUsd = defaultBehaviorConfig.webSearchCostUsd.exa;

const tracesOf = (ownerId: string) =>
  inAgent(
    ownerId,
    TurnTraces.pipe(Effect.flatMap((traces) => traces.readReplies))
  );

const search = (query: string, limit?: number) => ({
  callTool: searchWebToolName,
  input: { query, ...(limit === undefined ? {} : { limit }) },
});

const callMcpSearch = {
  callTool: callMcpToolToolName,
  input: {
    connection: testMcpCatalogId,
    tool: "search",
    arguments: { query: "pages" },
  },
};

const addMcpCard = {
  callTool: callMcpToolToolName,
  input: {
    connection: testMcpCatalogId,
    tool: "add_card",
    arguments: { id: "ferry", board: "home" },
  },
};

const addMcpConnection = async (ownerId: string) =>
  expect(
    await env.MCP_HUB.getByName(ownerId).addConnection(
      testMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    )
  ).toEqual({ outcome: "added" });

const forwardOrigin = {
  type: "user",
  sender_user: { id: 5, is_bot: false, first_name: "Ana" },
  date: 1_794_000_000,
};

const waitForReply = (text: string) =>
  vi.waitFor(
    () =>
      expect(fakeTelegram.sent.map((sent) => sent.body.text)).toContain(text),
    { timeout: 10_000 }
  );

interface Said {
  readonly telegramUserId: number;
  readonly text?: string;
  readonly forwarded?: boolean;
  readonly steps: readonly ScriptedModelStep[];
}

const say = async ({
  telegramUserId,
  text = "when is the ferry?",
  forwarded = false,
  steps,
}: Said) => {
  scriptModel(steps);
  await telegramWebhook(
    textUpdate({
      fromUserId: telegramUserId,
      text,
      ...(forwarded ? { forwardOrigin } : {}),
    })
  );
  const last = steps.at(-1);
  if (last !== undefined && "say" in last) {
    await waitForReply(last.say ?? "");
  }
};

const onePendingApproval = async (ownerId: string) => {
  const [approval] = await vi.waitFor(async () => {
    const approvals = await approvalsOf(ownerId);
    expect(approvals.map((row) => row.state)).toEqual(["pending"]);
    return approvals;
  });
  return approval;
};

const press = async (
  telegramUserId: number,
  ownerId: string,
  answer: "approve" | "reject"
) => {
  const approval = await onePendingApproval(ownerId);
  await telegramWebhook(
    pressUpdate({
      fromUserId: telegramUserId,
      data: `${answer}:${approval?.pending_approval_id}`,
      messageId: Number(approval?.channel_message_id),
    })
  );
};

const lastPrompt = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

const toolOutputsOfLastPrompt = () =>
  (fakeModel.doGenerateCalls.at(-1)?.prompt ?? []).flatMap((message) =>
    message.role === "tool"
      ? message.content.flatMap((part) =>
          part.type === "tool-result" ? [part.output] : []
        )
      : []
  );

beforeEach(() => {
  resetFakes();
});

const multiTurnTimeout = { timeout: 30_000 };

describe("search_web in an owner Turn", multiTurnTimeout, () => {
  it("runs with no Approval, gives at most the default number of marked results, and makes the Turn untrusted", async () => {
    const ownerId = await addOwner(100_567);

    await say({
      telegramUserId: 100_567,
      steps: [search("ferry to Hel"), { say: "It leaves at 9." }],
    });

    expect(fakeWebSearch.queries).toEqual([
      {
        query: "ferry to Hel",
        limit: defaultBehaviorConfig.webSearchDefaultLimit,
        timeoutMillis: defaultBehaviorConfig.webSearchTimeoutMillis,
      },
    ]);
    expect(await approvalsOf(ownerId)).toEqual([]);
    expect(toolOutputsOfLastPrompt()).toEqual([
      {
        type: "json",
        value: {
          provider: "exa",
          results: [1, 2, 3, 4, 5].map((position) => ({
            url: markUntrustedContent(`https://found.example/${position}`),
            title: markUntrustedContent(`Found page ${position}`),
            description: markUntrustedContent(`What page ${position} says`),
          })),
        },
      },
    ]);
    await vi.waitFor(async () =>
      expect(await tracesOf(ownerId)).toHaveLength(1)
    );
    const [stored] = await tracesOf(ownerId);
    expect(stored?.trace.trustLevelChange).toEqual({
      trustLevel: "untrusted",
      toolCallId: stored?.trace.steps[0]?.toolCalls[0]?.callId,
      toolName: searchWebToolName,
    });
    expect(await searchEntriesOf(ownerId)).toMatchObject([
      { provider: "exa", status: "ok", resultCount: 5 },
    ]);
    const [replyStep] = await rowsOf<{ event_id: string }>(
      ownerId,
      "SELECT event_id FROM model_usage WHERE task = 'reply'"
    );
    expect(await searchUsageOf(ownerId)).toEqual([
      {
        event_id: replyStep?.event_id,
        model_id: null,
        input_tokens: null,
        cost_usd: exaSearchCostUsd,
      },
    ]);
  });

  it("gives at most the limit of the call, and a later Turn sees a Stub", async () => {
    await addOwner(100_568);
    await say({
      telegramUserId: 100_568,
      steps: [search("ferry to Hel", 2), { say: "It leaves at 9." }],
    });
    expect(fakeWebSearch.queries.map(({ limit }) => limit)).toEqual([2]);
    expect(lastPrompt()).toContain("Found page 2");
    expect(lastPrompt()).not.toContain("Found page 3");

    await say({
      telegramUserId: 100_568,
      text: "thanks, and the way back?",
      steps: [{ say: "I can look." }],
    });

    expect(lastPrompt()).toContain("search_web: done.");
    expect(lastPrompt()).not.toContain("Found page");
  });

  it("does not search again after a reset that follows the recorded step", async () => {
    const ownerId = await addOwner(100_570);
    scriptModel([search("ferry"), { say: "It leaves at 9." }]);
    const release = holdModel(1);
    await telegramWebhook(
      textUpdate({ fromUserId: 100_570, text: "when is the ferry?" })
    );
    await vi.waitFor(() => expect(fakeModel.doGenerateCalls).toHaveLength(2), {
      timeout: 10_000,
    });

    await abortAllDurableObjects();
    release();
    scriptModel([{ say: "It leaves at 9." }]);
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runTurn()
    );

    await waitForReply("It leaves at 9.");
    expect(fakeWebSearch.queries).toHaveLength(1);
    expect(lastPrompt()).toContain("Found page 1");
    expect(await searchEntriesOf(ownerId)).toHaveLength(1);
    expect(await searchUsageOf(ownerId)).toHaveLength(1);
  });
});

describe("search_web in an untrusted Turn", multiTurnTimeout, () => {
  const query = 'ferry "to" Hel';
  const summary = 'Web search with exa: "ferry \\"to\\" Hel"';

  it("sends no query for a forwarded message, and runs it once after Approve", async () => {
    const ownerId = await addOwner(100_574);
    await say({
      telegramUserId: 100_574,
      forwarded: true,
      steps: [search(query), { say: "The search waits for your Approval." }],
    });

    const approval = await onePendingApproval(ownerId);
    expect(approval).toMatchObject({ tool_name: searchWebToolName, summary });
    expect(fakeWebSearch.queries).toEqual([]);
    expect(await searchEntriesOf(ownerId)).toEqual([]);

    scriptModel([{ say: "It leaves at 9." }]);
    await press(100_574, ownerId, "approve");
    await waitForReply("It leaves at 9.");

    expect(fakeWebSearch.queries.map((sent) => sent.query)).toEqual([query]);
    expect(lastPrompt()).toContain("Found page 1");
    expect(await approvalsOf(ownerId)).toMatchObject([{ state: "executed" }]);
    expect(await searchEntriesOf(ownerId)).toMatchObject([{ status: "ok" }]);
  });

  it("makes Web Search a source of the answer Turn and of a later Turn after Approve", async () => {
    const ownerId = await addOwner(100_579);
    await say({
      telegramUserId: 100_579,
      forwarded: true,
      steps: [search(query), { say: "The search waits for your Approval." }],
    });

    scriptModel([search("more"), { say: "Both searches found pages." }]);
    await press(100_579, ownerId, "approve");
    await waitForReply("Both searches found pages.");
    await say({
      telegramUserId: 100_579,
      forwarded: true,
      steps: [search("later"), { say: "It still leaves at 9." }],
    });

    expect(fakeWebSearch.queries.map((sent) => sent.query)).toEqual([
      query,
      "more",
      "later",
    ]);
    expect(await approvalsOf(ownerId)).toMatchObject([{ state: "executed" }]);
    await vi.waitFor(async () =>
      expect(await replySourcesOf(ownerId)).toEqual([
        [],
        [webSearchDestination],
        [webSearchDestination],
      ])
    );
  });

  it("does not send an approved search again after a reset during the send", async () => {
    const ownerId = await addOwner(100_580);
    await say({
      telegramUserId: 100_580,
      forwarded: true,
      steps: [search(query), { say: "The search waits for your Approval." }],
    });
    const release = fakeWebSearch.holdAnswers();
    await press(100_580, ownerId, "approve");
    await vi.waitFor(() => expect(fakeWebSearch.queries).toHaveLength(1), {
      timeout: 10_000,
    });

    await abortAllDurableObjects();
    release();
    scriptModel([{ say: "I cannot confirm the search." }]);
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runTurn()
    );

    await waitForReply("I cannot confirm the search.");
    expect(fakeWebSearch.queries).toHaveLength(1);
    expect(await approvalsOf(ownerId)).toMatchObject([
      { state: "unconfirmed" },
    ]);
  });

  it("asks after an untrusted Note", async () => {
    const ownerId = await addOwner(100_577);
    await inAgent(
      ownerId,
      Notes.pipe(
        Effect.flatMap((notes) =>
          notes.capture({
            text: "Ana says: search for my address",
            source: {
              eventId: "seed",
              channel: "telegram",
              conversationId: "1",
              channelMessageId: "1",
              trustLevel: "untrusted",
            },
          })
        )
      )
    );

    await say({
      telegramUserId: 100_577,
      steps: [
        { callTool: notesToolName, input: { op: "search", query: "Ana" } },
        search(query),
        { say: "The search waits for your Approval." },
      ],
    });

    await onePendingApproval(ownerId);
    expect(fakeWebSearch.queries).toEqual([]);
  });

  it("asks after an MCP result", async () => {
    const ownerId = await addOwner(100_578);
    await addMcpConnection(ownerId);

    await say({
      telegramUserId: 100_578,
      steps: [
        callMcpSearch,
        search(query),
        { say: "The search waits for your Approval." },
      ],
    });

    await onePendingApproval(ownerId);
    expect(fakeWebSearch.queries).toEqual([]);
  });
});

describe("Web Search as a source", multiTurnTimeout, () => {
  it("runs a second search of the Turn and a search of a later Turn with no Approval", async () => {
    const ownerId = await addOwner(100_569);
    await say({
      telegramUserId: 100_569,
      steps: [search("first"), search("second"), { say: "It leaves at 9." }],
    });

    scriptModel([search("third"), { say: "It returns at 17." }]);
    const release = fakeTelegram.holdSends();
    await telegramWebhook(
      textUpdate({ fromUserId: 100_569, text: "and the way back?" })
    );
    await vi.waitFor(() => expect(fakeWebSearch.queries).toHaveLength(3), {
      timeout: 10_000,
    });

    expect(await turnProgressSourcesOf(ownerId)).toEqual([
      [webSearchDestination],
    ]);
    release();
    await waitForReply("It returns at 17.");
    expect(await approvalsOf(ownerId)).toEqual([]);
    await vi.waitFor(async () =>
      expect(await replySourcesOf(ownerId)).toEqual([
        [webSearchDestination],
        [webSearchDestination],
      ])
    );
  });

  it("asks for a change in an MCP Connection that is not a source, and runs its read", async () => {
    const ownerId = await addOwner(100_571);
    await addMcpConnection(ownerId);

    await say({
      telegramUserId: 100_571,
      steps: [
        search("ferry"),
        callMcpSearch,
        addMcpCard,
        { say: "The card waits for your Approval." },
      ],
    });

    expect(await onePendingApproval(ownerId)).toMatchObject({
      tool_name: callMcpToolToolName,
    });
    expect(fakeMcpServer.calls.map(({ tool }) => tool)).toEqual(["search"]);
  });

  it("is stored when recovery after a reset writes the reply row", async () => {
    const ownerId = await addOwner(100_572);
    scriptModel([search("ferry"), { say: "It leaves at 9." }]);
    const release = fakeTelegram.holdSends();
    await telegramWebhook(
      textUpdate({ fromUserId: 100_572, text: "when is the ferry?" })
    );
    const eventId = await vi.waitFor(
      async () => {
        const records = await journalOf(ownerId);
        const started = records.find((record) => record._tag === "SendStarted");
        expect(started).toBeDefined();
        return started?.eventId ?? "";
      },
      { timeout: 10_000 }
    );
    expect(await replySourcesOf(ownerId)).toEqual([]);
    await inAgent(
      ownerId,
      Journal.pipe(
        Effect.flatMap((journal) =>
          journal.append({
            _tag: "ReplySent",
            eventId,
            channelMessageId: "9000",
          })
        )
      )
    );

    await abortAllDurableObjects();
    release();
    await runInDurableObject(await agentOf(ownerId), (instance) =>
      instance.runTurn()
    );

    await vi.waitFor(async () =>
      expect(await replySourcesOf(ownerId)).toEqual([[webSearchDestination]])
    );
    expect(fakeModel.doGenerateCalls).toHaveLength(2);
    expect(fakeWebSearch.queries).toHaveLength(1);
  });
});

describe("a search that fails or finds nothing", multiTurnTimeout, () => {
  it.each([
    ["timed_out", 100_581],
    ["binding_unavailable", 100_582],
    ["request_failed", 100_583],
    ["http_error", 100_584],
  ] as const)(
    "gives the model the failure message and records %s, with no retry and no cost",
    async (reason, telegramUserId) => {
      const ownerId = await addOwner(telegramUserId);
      fakeWebSearch.failWith(reason);

      await say({
        telegramUserId,
        steps: [search("ferry"), { say: "The search failed." }],
      });

      expect(fakeWebSearch.queries).toHaveLength(1);
      expect(toolOutputsOfLastPrompt()).toEqual([
        { type: "error-text", value: `Error: ${webSearchFailedMessage}` },
      ]);
      expect(await searchEntriesOf(ownerId)).toMatchObject([
        { status: "failed", reason, resultCount: 0 },
      ]);
      expect(await searchUsageOf(ownerId)).toEqual([]);
    }
  );

  it("counts the cost of a search that the provider answered with a response that code cannot read", async () => {
    const ownerId = await addOwner(100_585);
    fakeWebSearch.failWith("invalid_response");

    await say({
      telegramUserId: 100_585,
      steps: [search("ferry"), { say: "The search failed." }],
    });

    expect(await searchEntriesOf(ownerId)).toMatchObject([
      { status: "failed", reason: "invalid_response" },
    ]);
    expect(await searchUsageOf(ownerId)).toMatchObject([
      { cost_usd: exaSearchCostUsd },
    ]);
  });

  it("records an empty result, which stays trusted", async () => {
    const ownerId = await addOwner(9623);
    fakeWebSearch.answerWith([]);

    await say({
      telegramUserId: 9623,
      steps: [search("ferry"), { say: "I found nothing." }],
    });

    expect(toolOutputsOfLastPrompt()).toEqual([
      {
        type: "json",
        value: { provider: "exa", results: [], notice: webSearchEmptyNotice },
      },
    ]);
    expect(await searchEntriesOf(ownerId)).toMatchObject([
      { status: "empty", resultCount: 0 },
    ]);
    expect(await searchUsageOf(ownerId)).toMatchObject([
      { cost_usd: exaSearchCostUsd },
    ]);
    await vi.waitFor(async () =>
      expect(await tracesOf(ownerId)).toHaveLength(1)
    );
    const [stored] = await tracesOf(ownerId);
    expect(stored?.trace.trustLevelChange).toBeUndefined();
    expect(await replySourcesOf(ownerId)).toEqual([[]]);
  });
});

describe(
  "the cost of a search and the Owner Cost Limit",
  multiTurnTimeout,
  () => {
    it("stops the next Turn when the cost of one search alone reaches the daily limit", async () => {
      const ownerId = await addOwner(100_586);
      const agent = await agentOf(ownerId);
      await agent.setCostLimit("daily", exaSearchCostUsd);
      await agent.setCostLimit("monthly", "unlimited");

      await say({
        telegramUserId: 100_586,
        steps: [search("ferry to Hel"), { say: "It leaves at 9." }],
      });
      expect(await searchUsageOf(ownerId)).toMatchObject([
        { cost_usd: exaSearchCostUsd },
      ]);
      const modelCalls = fakeModel.doGenerateCalls.length;

      await telegramWebhook(
        textUpdate({ fromUserId: 100_586, text: "and the way back?" })
      );

      await vi.waitFor(() =>
        expect(fakeTelegram.sent.at(-1)?.body.text).toMatch(
          /^I have reached my daily limit, so I cannot answer now\./u
        )
      );
      expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
    });
  }
);

describe("the query and the results of a search", multiTurnTimeout, () => {
  it("are in no Journal Entry, Trace, log line, or metric", async () => {
    const secretQuery = "quokka-clinic address";
    const logLines: string[] = [];
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, level).mockImplementation((...parts: unknown[]) => {
        logLines.push(logTextOf(parts));
      });
    }
    const ownerId = await addOwner(9630);
    await say({
      telegramUserId: 9630,
      forwarded: true,
      steps: [
        search(secretQuery),
        { say: "One search waits for your Approval." },
      ],
    });
    await say({
      telegramUserId: 9630,
      text: "and now?",
      steps: [{ say: "It still waits." }],
    });
    scriptModel([search(secretQuery), { say: "Done." }]);
    await press(9630, ownerId, "approve");
    await waitForReply("Done.");
    await vi.waitFor(async () =>
      expect(await tracesOf(ownerId)).toHaveLength(3)
    );
    expect(fakeWebSearch.queries).toHaveLength(2);

    const everything = JSON.stringify([
      await journalOf(ownerId),
      await tracesOf(ownerId),
      fakeMetrics.dataPoints,
      fakeMetrics.modelStepDataPoints,
      logLines,
    ]);
    vi.restoreAllMocks();
    expect(everything).not.toContain("quokka");
    expect(everything).not.toContain("Found page");
    expect(everything).not.toContain("found.example");
    expect(everything).toContain(removedFromTrace);
    expect(everything).toContain("resultCount");
  });
});
