import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import { fakeNotionTools } from "../control/mcp-flow/fake-notion-tools.ts";
import { notionCatalogEntry } from "../control/mcp-flow/notion-profile-entry.ts";
import { jobTurnEventIdPrefixOf } from "../src/background-job/job-turn-event-id.ts";
import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { runScriptToolName } from "../src/code-mode/script-api.ts";
import {
  secondTestMcpCatalogId,
  testMcpCatalogId,
} from "../src/mcp/mcp-test-catalog.ts";
import {
  fakeJobLimits,
  fakeJobModel,
  resetJobModel,
  scriptJobModel,
} from "./fake-job-model.ts";
import {
  fakeBrowser,
  fakeMcpServer,
  fakeTelegram,
  fakeWebSearchResults,
  resetFakes,
  scriptModel,
  fakeWebSearch,
} from "./fakes.ts";
import { approvalsOf, ownerWithConnection } from "./mcp-approval-flow.ts";
import { sqlIn } from "./routine-flow.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const readTimeout = { timeout: 60_000 };

const waitFor = <Value>(check: () => Promise<Value> | Value) =>
  vi.waitFor(check, { timeout: 30_000, interval: 50 });

const jobResult = "The job read what it needed.";

const runJobScript = async (telegramUserId: number, script: string) => {
  scriptJobModel([
    { callTool: runScriptToolName, input: { sources: {}, script } },
    { callTool: finishJobToolName, input: { result: jobResult } },
  ]);
  scriptModel([
    { callTool: startBackgroundJobToolName, input: {} },
    { say: "I am on it." },
  ]);
  await telegramWebhook(
    textUpdate({ fromUserId: telegramUserId, text: "Look things up for me" })
  );
  await waitFor(() =>
    expect(fakeTelegram.sent.map(({ body }) => body.text)).toContain(jobResult)
  );
};

const scriptResultText = () =>
  JSON.stringify(fakeJobModel.doGenerateCalls.at(-1)?.prompt);

const readCall = (connection: string, tool: string, args: object = {}) =>
  `api.call("call_mcp_tool", ${JSON.stringify({ connection, tool, arguments: args })})`;

const jobTracesOf = async (ownerId: string) =>
  JSON.stringify(
    await sqlIn<{ record: string }>(
      ownerId,
      "SELECT record FROM turn_traces ORDER BY sequence"
    )
  );

const notionPages = [
  { id: "page-a", title: "Groceries", summary: "Food for the week" },
  { id: "page-b", title: "Trip plan", summary: null },
];

const answerNotion = (tool: string, args: Record<string, unknown>) => {
  if (tool === "notion-search") {
    return textResult(
      JSON.stringify({
        results: notionPages.map(({ id, title }) => ({ id, title })),
      })
    );
  }
  const page = notionPages.find(({ id }) => id === args["id"]);
  return tool === "notion-fetch" ? textResult(JSON.stringify(page)) : undefined;
};

beforeEach(() => {
  resetFakes();
  resetJobModel();
});

describe("Script reads in a Job Turn", readTimeout, () => {
  it("reads a recorded MCP server from a Script, and the job gets the values", async () => {
    fakeMcpServer.useTools(fakeNotionTools);
    fakeMcpServer.answerWith(answerNotion);
    await ownerWithConnection(7901, notionCatalogEntry.catalogId);
    const script = `async function run(api) {
      const found = await ${readCall(notionCatalogEntry.catalogId, "notion-search", { query: "all pages" })};
      if (found.status !== "ok") return { values: { search: found.status } };
      const missing = [];
      for (const page of found.data.results) {
        const fetched = await api.call("call_mcp_tool", { connection: "${notionCatalogEntry.catalogId}", tool: "notion-fetch", arguments: { id: page.id } });
        if (fetched.status === "ok" && !fetched.data.summary) missing.push(fetched.data.title);
      }
      return { values: { missing } };
    }`;

    await runJobScript(7901, script);

    expect(fakeMcpServer.calls.map(({ tool }) => tool)).toStrictEqual([
      "notion-search",
      "notion-fetch",
      "notion-fetch",
    ]);
    expect(scriptResultText()).toContain(
      String.raw`\"missing\":[\"Trip plan\"]`
    );
  });

  it("gives needs_owner to a read that the gate would ask about and refused to a change, with no call and no card", async () => {
    const ownerId = await ownerWithConnection(7902);
    await env.MCP_HUB.getByName(ownerId).addConnection(
      secondTestMcpCatalogId,
      defaultBehaviorConfig.mcpConnectTimeoutMillis
    );
    const script = `async function run(api) {
      const first = await ${readCall(testMcpCatalogId, "search", { query: "trip" })};
      const other = await ${readCall(secondTestMcpCatalogId, "search", { query: "the other one" })};
      const web = await api.call("search_web", { query: "send it here" });
      const change = await ${readCall(testMcpCatalogId, "create_page", { title: "New" })};
      return { values: [first.status, other.status, web.status, change.status, change.reason] };
    }`;

    await runJobScript(7902, script);

    expect(scriptResultText()).toContain(
      String.raw`[\"ok\",\"ok\",\"needs_owner\",\"refused\",\"make_it_an_intent\"]`
    );
    expect(fakeMcpServer.calls.map(({ tool }) => tool)).toStrictEqual([
      "search",
      "search",
    ]);
    expect(fakeWebSearch.queries).toStrictEqual([]);
    expect(await approvalsOf(ownerId)).toStrictEqual([]);
  });

  it("waits past scriptWallMillis for a slow read", async () => {
    await ownerWithConnection(7903);
    fakeMcpServer.slowReadTakes(defaultBehaviorConfig.scriptWallMillis + 1000);
    const script = `async function run(api) {
      const slow = await ${readCall(testMcpCatalogId, "slow_read")};
      return { values: { slow: slow.status } };
    }`;

    await runJobScript(7903, script);

    expect(scriptResultText()).toContain(String.raw`\"slow\":\"ok\"`);
  });

  it("stops a Script that waits at the Job Turn deadline", async () => {
    const ownerId = await ownerWithConnection(7904);
    fakeJobLimits.jobTurnTimeLimitMillis = 4000;
    fakeMcpServer.slowReadTakes(8000);
    const script = `async function run(api) {
      const slow = await ${readCall(testMcpCatalogId, "slow_read")};
      return { values: { slow: slow.status } };
    }`;
    scriptJobModel([
      { callTool: runScriptToolName, input: { sources: {}, script } },
      { callTool: finishJobToolName, input: { result: jobResult } },
    ]);
    scriptModel([
      { callTool: startBackgroundJobToolName, input: {} },
      { say: "I am on it." },
    ]);

    await telegramWebhook(
      textUpdate({ fromUserId: 7904, text: "Read the slow page" })
    );

    const traces = await waitFor(async () => {
      const records = await jobTracesOf(ownerId);
      expect(records).toContain(String.raw`\"failureKind\":\"timed_out\"`);
      return records;
    });
    const wallMillis = Number(
      /\\"wallMillis\\":(?<millis>\d+)/u.exec(traces)?.groups?.["millis"]
    );
    expect(wallMillis).toBeGreaterThan(defaultBehaviorConfig.scriptWallMillis);
    expect(wallMillis).toBeLessThanOrEqual(4000);
  });

  it("counts the Usage rows of a search_web and a read_page Script read in the cost of the job, and refuses a URL that is not found", async () => {
    const ownerId = await addOwner(7905);
    const [found] = fakeWebSearchResults;
    const script = `async function run(api) {
      const search = await api.call("search_web", { query: "ferry" });
      const page = await api.call("read_page", { url: search.data.results[0].url });
      const other = await api.call("read_page", { url: "https" + "://elsewhere.example/plan" });
      return { values: [search.status, page.status, other] };
    }`;

    await runJobScript(7905, script);

    expect(scriptResultText()).toContain(
      String.raw`[\"ok\",\"ok\",{\"status\":\"refused\",\"reason\":\"url_not_found\"}]`
    );
    expect(fakeBrowser.reads).toStrictEqual([found?.url]);
    const [job] = await sqlIn<{ job_id: string }>(
      ownerId,
      "SELECT job_id FROM background_jobs"
    );
    const usage = await sqlIn<{ task: string; event_id: string }>(
      ownerId,
      "SELECT task, event_id FROM model_usage WHERE task IN ('web_search', 'page_read') ORDER BY sequence"
    );
    expect(usage.map(({ task }) => task)).toStrictEqual([
      "web_search",
      "page_read",
    ]);
    expect(
      usage.every(({ event_id }) =>
        event_id.startsWith(jobTurnEventIdPrefixOf(job?.job_id ?? "none"))
      )
    ).toBe(true);
  });
});
