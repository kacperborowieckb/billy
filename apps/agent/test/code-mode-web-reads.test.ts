import { runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { runScriptToolName } from "../src/code-mode/script-api.ts";
import { Journal } from "../src/journal/journal.ts";
import { webSearchDestination } from "../src/web-search/web-search-names.ts";
import {
  fakeBrowser,
  fakeTelegram,
  fakeWebSearch,
  fakeWebSearchResults,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { agentOf, approvalsOf } from "./mcp-approval-flow.ts";
import { lastToolResult, sqlIn } from "./routine-flow.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const readTimeout = { timeout: 60_000 };

const searchQuery = "phone review prices";

const ask = async (userId: number, script: string) => {
  scriptModel([
    { callTool: runScriptToolName, input: { sources: {}, script } },
    { say: "Answered." },
  ]);
  const sentBefore = fakeTelegram.sent.length;
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: "compare the reviews" })
  );
  await vi.waitFor(
    () =>
      expect(
        fakeTelegram.sent
          .slice(sentBefore)
          .some(({ body }) => body.text?.includes("Answered.") === true)
      ).toBe(true),
    { timeout: 20_000 }
  );
};

const resultText = () =>
  JSON.stringify(lastToolResult()).replaceAll(String.raw`\"`, `"`);

const journalTagsOf = async (ownerId: string) => {
  const entries = await runInDurableObject(await agentOf(ownerId), (agent) =>
    agent.runtime.runPromise(
      Journal.pipe(Effect.flatMap((journal) => journal.read))
    )
  );
  return entries.flatMap(({ record }) =>
    record._tag === "WebSearched" || record._tag === "PageRead"
      ? [record._tag]
      : []
  );
};

const usageTasksOf = async (ownerId: string) => {
  const rows = await sqlIn<{ task: string }>(
    ownerId,
    "SELECT task FROM model_usage WHERE task IN ('web_search', 'page_read') ORDER BY sequence"
  );
  return rows.map(({ task }) => task);
};

const lastTraceOf = async (ownerId: string) => {
  const rows = await sqlIn<{ record: string }>(
    ownerId,
    "SELECT record FROM turn_traces ORDER BY sequence"
  );
  return rows.at(-1)?.record ?? "";
};

const readRecordsOf = async (ownerId: string) => {
  const trace = JSON.parse(await lastTraceOf(ownerId)) as {
    readonly steps: readonly {
      readonly toolCalls: readonly {
        readonly scriptRun?: { readonly reads: readonly unknown[] };
      }[];
    }[];
  };
  return trace.steps.flatMap(({ toolCalls }) =>
    toolCalls.flatMap(({ scriptRun }) => scriptRun?.reads ?? [])
  );
};

const searchThenReadScript = `async function run(api) {
  const found = await api.call("search_web", { query: "${searchQuery}", limit: 3 });
  if (found.status !== "ok") return { values: { search: found } };
  const pages = [];
  for (const result of found.data.results.slice(0, 2)) {
    const page = await api.call("read_page", { url: result.url });
    pages.push(page.status === "ok" ? page.data.url : page.status);
  }
  return { values: { titles: found.data.results.map((result) => result.title), pages } };
}`;

const [firstFound, secondFound] = fakeWebSearchResults;

beforeEach(() => {
  resetFakes();
});

describe("Script reads of the web", readTimeout, () => {
  it("searches, then reads the found pages with no tap, and writes the Usage rows and Journal Entries of the model calls", async () => {
    const ownerId = await addOwner(8891);

    await ask(8891, searchThenReadScript);

    expect(resultText()).toContain(
      `"pages":["${firstFound?.url}","${secondFound?.url}"]`
    );
    expect(fakeWebSearch.queries).toMatchObject([{ query: searchQuery }]);
    expect(fakeBrowser.reads).toStrictEqual([
      firstFound?.url,
      secondFound?.url,
    ]);
    expect(await approvalsOf(ownerId)).toStrictEqual([]);
    expect(await usageTasksOf(ownerId)).toStrictEqual([
      "web_search",
      "page_read",
      "page_read",
    ]);
    expect(await journalTagsOf(ownerId)).toStrictEqual([
      "WebSearched",
      "PageRead",
      "PageRead",
    ]);
    const reads = await readRecordsOf(ownerId);
    expect(reads).toMatchObject([
      {
        tool: "search_web",
        destination: webSearchDestination,
        decision: "Run",
      },
      { tool: "read_page", decision: "RunFoundUrl", status: "ok" },
      { tool: "read_page", decision: "RunFoundUrl", status: "ok" },
    ]);
    expect(JSON.stringify(reads)).not.toContain(searchQuery);
    expect(await lastTraceOf(ownerId)).not.toContain("The ferry leaves at 9");
  });

  it("gives needs_owner to a read of a URL that is not a Found URL after outside text, and Browser Run gets no call, and runs a next search to the web-search Source Connection", async () => {
    const ownerId = await addOwner(8892);
    const script = `async function run(api) {
      const found = await api.call("search_web", { query: "ferry" });
      const other = await api.call("read_page", { url: "https://elsewhere.example/plan" });
      const again = await api.call("search_web", { query: "ferry times" });
      return { values: [found.status, other, again.status] };
    }`;

    await ask(8892, script);

    expect(resultText()).toContain(`["ok",{"status":"needs_owner"},"ok"]`);
    expect(fakeBrowser.reads).toStrictEqual([]);
    expect(await approvalsOf(ownerId)).toStrictEqual([]);
    expect(await usageTasksOf(ownerId)).toStrictEqual([
      "web_search",
      "web_search",
    ]);
    expect(await readRecordsOf(ownerId)).toMatchObject([
      { tool: "search_web", status: "ok" },
      { tool: "read_page", decision: "AskOwner", status: "needs_owner" },
      { tool: "search_web", decision: "Run", status: "ok" },
    ]);
  });

  it("gives failed with the fixed kind for a failed page read and a failed search", async () => {
    await addOwner(8893);
    const blockedUrl = "https://blocked.example/";
    fakeBrowser.answer(blockedUrl, { status: 403 });
    const script = `async function run(api) {
      const page = await api.call("read_page", { url: "${blockedUrl}" });
      return { values: [page] };
    }`;

    await ask(8893, script);

    expect(resultText()).toContain(`{"status":"failed","kind":"blocked"}`);

    fakeWebSearch.failWith("timed_out");
    await ask(
      8893,
      `async function run(api) {
        return { values: [await api.call("search_web", { query: "ferry" })] };
      }`
    );

    expect(resultText()).toContain(`{"status":"failed","kind":"timed_out"}`);
  });

  it("gives the Script the page text and the final URL", async () => {
    await addOwner(8894);
    const url = "https://owner.example/ferry";
    const script = `async function run(api) {
      const page = await api.call("read_page", { url: "${url}" });
      return { values: { url: page.data.url, ferry: page.data.markdown.includes("ferry leaves at 9"), same: page.text === JSON.stringify(page.data) } };
    }`;

    await ask(8894, script);

    expect(resultText()).toContain(`{"url":"${url}","ferry":true,"same":true}`);
  });
});
