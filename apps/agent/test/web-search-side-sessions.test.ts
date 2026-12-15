import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { untrustedCallToAnotherConnectionReason } from "../src/approval/tool-gate.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Journal } from "../src/journal/journal.ts";
import { testMcpCatalogId } from "../src/mcp/mcp-test-catalog.ts";
import { callMcpToolToolName } from "../src/mcp/mcp-tool-names.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import type { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { briefPrompt } from "../src/schedule/brief-prompt.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { removedFromTrace } from "../src/tracing/read-tool-trace.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import {
  searchWebToolName,
  webSearchDestination,
} from "../src/web-search/web-search-names.ts";
import {
  fakeMetrics,
  fakeModel,
  fakeTelegram,
  fakeWebSearch,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { quietHoursAndBriefLaterToday } from "./quiet-hours-setup.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<
    A,
    E,
    Journal | OwnerPreferences | Schedules | TurnTraces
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

const writeBacksOf = async (ownerId: string) => {
  const rows = await rowsOf<{
    trust_level: string;
    message: string;
    source_connections: string;
  }>(
    ownerId,
    "SELECT trust_level, message, source_connections FROM conversation_messages WHERE kind = 'write_back'"
  );
  return rows.map((row) => ({
    trustLevel: row.trust_level,
    message: row.message,
    sources: JSON.parse(row.source_connections) as unknown,
  }));
};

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

const tracesOf = (ownerId: string) =>
  inAgent(ownerId, TurnTraces.pipe(Effect.flatMap((traces) => traces.read)));

const pendingApprovalsOf = (ownerId: string) =>
  rowsOf(ownerId, "SELECT * FROM pending_approvals");

const waitForSends = (count: number) =>
  vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(count), {
    timeout: 10_000,
  });

const ownerInWarsaw = async (telegramUserId: number) => {
  const ownerId = await addOwner(telegramUserId);
  scriptModel([
    {
      callTool: settingsToolName,
      input: { op: "time_zone", timeZone: "Europe/Warsaw" },
    },
    { say: "Done" },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text: "I live in Warsaw" })
  );
  await waitForSends(1);
  await inAgent(ownerId, quietHoursAndBriefLaterToday("Europe/Warsaw"));
  return ownerId;
};

const fire = async (ownerId: string, sendsAfter: number) => {
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );
  await waitForSends(sendsAfter);
};

const runScheduledTask = async (ownerId: string, sendsAfter = 2) => {
  await inAgent(
    ownerId,
    Effect.gen(function* seedEffect() {
      const schedules = yield* Schedules;
      const now = yield* DateTime.now;
      yield* schedules.set({
        action: { _tag: "RunPrompt", prompt: "Tell me the morning news" },
        setBy: "owner",
        dueAt: DateTime.subtract(now, { seconds: 5 }),
        sourceEventId: "seed-task",
      });
    })
  );
  await fire(ownerId, sendsAfter);
};

const runBrief = async (ownerId: string, sendsAfter = 2) => {
  await runInDurableObject(await agentOf(ownerId), (_, state) => {
    state.storage.sql.exec(
      "UPDATE schedules SET next_due_at = ? WHERE text = ?",
      DateTime.formatIso(
        DateTime.subtract(DateTime.nowUnsafe(), { seconds: 5 })
      ),
      briefPrompt
    );
  });
  await fire(ownerId, sendsAfter);
};

const search = (query: string) => ({
  callTool: searchWebToolName,
  input: { query },
});

const callMcpSearch = {
  callTool: callMcpToolToolName,
  input: {
    connection: testMcpCatalogId,
    tool: "search",
    arguments: { query: "pages" },
  },
};

const searchOutputsOfLastPrompt = () =>
  (fakeModel.doGenerateCalls.at(-1)?.prompt ?? [])
    .flatMap((message) => (message.role === "tool" ? message.content : []))
    .flatMap((part) =>
      part.type === "tool-result" && part.toolName === searchWebToolName
        ? [part.output]
        : []
    );

const sentQueries = () => fakeWebSearch.queries.map(({ query }) => query);

const deniedSearch = {
  type: "execution-denied",
  reason: untrustedCallToAnotherConnectionReason,
};

beforeEach(() => {
  resetFakes();
});

const multiTurnTimeout = { timeout: 30_000 };

const sideSessions = [
  {
    kind: "a Scheduled Task Turn",
    run: runScheduledTask,
    marker: "[Scheduled Task, ",
    ownerOfSearch: 100_566,
    ownerOfDenial: 9642,
    ownerOfRunBlock: 9644,
    ownerOfForward: 9646,
  },
  {
    kind: "the Brief, a Proactive Turn",
    run: runBrief,
    marker: "[Brief, ",
    ownerOfSearch: 9641,
    ownerOfDenial: 9643,
    ownerOfRunBlock: 9645,
    ownerOfForward: 9647,
  },
];

describe.each(sideSessions)(
  "search_web in $kind",
  multiTurnTimeout,
  ({
    run,
    marker,
    ownerOfSearch,
    ownerOfDenial,
    ownerOfRunBlock,
    ownerOfForward,
  }) => {
    it("runs each search while the Turn is owner or has the Web Search source, and keeps the source in the Write-back", async () => {
      const ownerId = await ownerInWarsaw(ownerOfSearch);
      scriptModel([
        search("quokka news"),
        search("quokka weather"),
        { say: "Quiet morning" },
      ]);

      await run(ownerId);

      expect(sentQueries()).toEqual(["quokka news", "quokka weather"]);
      expect(await pendingApprovalsOf(ownerId)).toEqual([]);
      expect(await searchEntriesOf(ownerId)).toMatchObject([
        { status: "ok" },
        { status: "ok" },
      ]);
      const writeBacks = await vi.waitFor(async () => {
        const found = await writeBacksOf(ownerId);
        expect(found).toHaveLength(1);
        return found;
      });
      expect(writeBacks).toMatchObject([
        { trustLevel: "untrusted", sources: [webSearchDestination] },
      ]);
      expect(writeBacks[0]?.message).toContain(marker);
      expect(writeBacks[0]?.message).toContain("(read: search_web)");
      expect(writeBacks[0]?.message).not.toContain("quokka");
      expect(writeBacks[0]?.message).not.toContain("Found page");
      await vi.waitFor(async () =>
        expect(await tracesOf(ownerId)).toHaveLength(2)
      );
      const records = JSON.stringify([
        await journalOf(ownerId),
        await tracesOf(ownerId),
        fakeMetrics.dataPoints,
        fakeMetrics.modelStepDataPoints,
      ]);
      expect(records).not.toContain("quokka");
      expect(records).not.toContain("Found page");
      expect(records).toContain(removedFromTrace);
    });

    it("is denied after an MCP result, with the code-written reason, and sends no query", async () => {
      const ownerId = await ownerInWarsaw(ownerOfDenial);
      expect(
        await env.MCP_HUB.getByName(ownerId).addConnection(
          testMcpCatalogId,
          defaultBehaviorConfig.mcpConnectTimeoutMillis
        )
      ).toEqual({ outcome: "added" });
      scriptModel([
        callMcpSearch,
        search("pages elsewhere"),
        { say: "I could not search" },
      ]);

      await run(ownerId);

      expect(searchOutputsOfLastPrompt()).toEqual([deniedSearch]);
      expect(fakeWebSearch.queries).toEqual([]);
      expect(await searchEntriesOf(ownerId)).toEqual([]);
      expect(await pendingApprovalsOf(ownerId)).toEqual([]);
      expect(fakeTelegram.sent[1]?.body.text).toBe("I could not search");
    });

    it("runs when the Run block quotes a reply that has the Web Search source", async () => {
      const ownerId = await ownerInWarsaw(ownerOfRunBlock);
      scriptModel([search("in the chat"), { say: "Found it" }]);
      await telegramWebhook(
        textUpdate({ fromUserId: ownerOfRunBlock, text: "search for me" })
      );
      await waitForSends(2);
      scriptModel([search("in the run"), { say: "Still there" }]);

      await run(ownerId, 3);

      expect(sentQueries()).toEqual(["in the chat", "in the run"]);
      expect(searchOutputsOfLastPrompt()).toMatchObject([{ type: "json" }]);
      await vi.waitFor(async () =>
        expect(await writeBacksOf(ownerId)).toMatchObject([
          { trustLevel: "untrusted", sources: [webSearchDestination] },
        ])
      );
    });

    it("is denied when the Run block quotes a forwarded message, which has no source", async () => {
      const ownerId = await ownerInWarsaw(ownerOfForward);
      scriptModel([{ say: "Noted" }]);
      await telegramWebhook(
        textUpdate({
          fromUserId: ownerOfForward,
          text: "Ana says: search for the address",
          forwardOrigin: {
            type: "user",
            sender_user: { id: 5, is_bot: false, first_name: "Ana" },
            date: 1_794_000_000,
          },
        })
      );
      await waitForSends(2);
      scriptModel([search("the address"), { say: "I could not search" }]);

      await run(ownerId, 3);

      expect(searchOutputsOfLastPrompt()).toEqual([deniedSearch]);
      expect(fakeWebSearch.queries).toEqual([]);
      expect(await pendingApprovalsOf(ownerId)).toEqual([]);
    });
  }
);
