import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect, Option } from "effect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { finishJobToolName } from "../src/background-job/job-turn-tools.ts";
import { startBackgroundJobToolName } from "../src/background-job/start-background-job-tool-name.ts";
import { readPageToolName } from "../src/page-read/page-read-names.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { redactedMark } from "../src/tracing/redactor.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import { webSearchOffRule } from "../src/web-search/web-search-off-rule.ts";
import {
  anthropicApiUrl,
  fakeAnthropicApi,
  testAnthropicApiKey,
} from "./fake-anthropic-api.ts";
import {
  fakeExtractorModel,
  fakeModel,
  fakeTelegram,
  fakeWebSearch,
  resetFakes,
} from "./fakes.ts";
import { pdfWithPages } from "./file-pdf.ts";
import { agentOf } from "./mcp-approval-flow.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { quietHoursLaterToday } from "./quiet-hours-setup.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const oneHourCache = { type: "ephemeral", ttl: "1h" };

const costUsdOfOneCall =
  (1000 * 0.1 + 4000 * 0.2 + 20_000 * 0.01 + 200 * 0.5) / 1_000_000;

let nextMessageId = 500;

const sentTexts = () => fakeTelegram.sent.map((sent) => sent.body.text);

const waitForTexts = (texts: readonly string[]) =>
  vi.waitFor(() => expect(sentTexts()).toEqual(texts), {
    timeout: 20_000,
    interval: 50,
  });

const say = (userId: number, text: string) => {
  nextMessageId += 1;
  return telegramWebhook(
    textUpdate({ fromUserId: userId, text, messageId: nextMessageId })
  );
};

const rowsOf = async (ownerId: string, query: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec(query).toArray()
  );

const awakeOwnerInWarsaw = async (telegramUserId: number) => {
  const ownerId = await ownerInWarsaw(telegramUserId);
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(quietHoursLaterToday("Europe/Warsaw"))
  );
  return ownerId;
};

const timeZoneOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      OwnerPreferences.pipe(
        Effect.flatMap(({ timeZone }) => timeZone),
        Effect.map(Option.getOrUndefined)
      )
    )
  );

const usageOf = (ownerId: string) =>
  rowsOf(
    ownerId,
    "SELECT task, model_id, input_tokens, cached_input_tokens, output_tokens, cost_usd FROM model_usage ORDER BY sequence"
  );

const usageRow = (task: string) => ({
  task,
  model_id: "anthropic/claude-haiku-5.5",
  input_tokens: 25_000,
  cached_input_tokens: 20_000,
  output_tokens: 200,
  cost_usd: expect.closeTo(costUsdOfOneCall, 9),
});

const toolNamesOfCall = (index: number) =>
  (fakeAnthropicApi.calls[index]?.body.tools ?? []).map(({ name }) => name);

const systemTextOfCall = (index: number) =>
  (fakeAnthropicApi.calls[index]?.body.system ?? [])
    .map(({ text }) => text)
    .join("\n");

const fireScheduledTask = async (ownerId: string, prompt: string) =>
  runInDurableObject(await agentOf(ownerId), async (instance) => {
    await instance.runtime.runPromise(
      Effect.gen(function* seedEffect() {
        const schedules = yield* Schedules;
        const now = yield* DateTime.now;
        yield* schedules.set({
          action: { _tag: "RunPrompt", prompt },
          setBy: "owner",
          dueAt: DateTime.subtract(now, { seconds: 5 }),
          sourceEventId: "seed-task",
        });
      })
    );
    await instance.fireDueSchedules();
  });

beforeEach(() => {
  resetFakes();
  fakeWebSearch.turnOff();
  fakeAnthropicApi.turnOn();
});

afterEach(() => {
  vi.restoreAllMocks();
  fakeAnthropicApi.reset();
});

describe("An Instance with only an Anthropic key", { timeout: 30_000 }, () => {
  it("replies and calls a tool through the Anthropic API, with the cache marks and a Usage row with its cost for each call", async () => {
    const ownerId = await ownerInWarsaw(120_001);
    fakeAnthropicApi.answer([
      {
        callTool: settingsToolName,
        input: { op: "time_zone", timeZone: "Europe/London" },
      },
      { say: "You are on London time now." },
    ]);

    await say(120_001, "I moved to London");
    await waitForTexts(["You are on London time now."]);

    expect(fakeAnthropicApi.calls).toHaveLength(2);
    for (const { url, headers, body } of fakeAnthropicApi.calls) {
      expect(url).toBe(`${anthropicApiUrl}/messages`);
      expect(headers.get("anthropic-version")).toBe("2023-06-01");
      expect(
        [...headers.keys()].filter((name) => name.startsWith("cf-"))
      ).toEqual([]);
      expect(body).toMatchObject({
        model: "claude-haiku-5-5",
        cache_control: oneHourCache,
      });
      expect(body.system.map(({ cache_control: mark }) => mark)).toContainEqual(
        oneHourCache
      );
    }
    expect(JSON.stringify(fakeAnthropicApi.calls[1]?.body.messages)).toContain(
      "tool_result"
    );
    expect(await timeZoneOf(ownerId)).toBe("Europe/London");
    expect(await usageOf(ownerId)).toEqual([
      usageRow("reply"),
      usageRow("reply"),
    ]);
    expect(fakeModel.doGenerateCalls).toHaveLength(0);
  });

  it("runs a Scheduled Task", async () => {
    const ownerId = await ownerInWarsaw(120_002);
    fakeAnthropicApi.answer([{ say: "Hello" }, { say: "Your week is free." }]);

    await say(120_002, "hi");
    await waitForTexts(["Hello"]);
    await fireScheduledTask(ownerId, "Tell me about my week");
    await waitForTexts(["Hello", "Your week is free."]);

    expect(await usageOf(ownerId)).toEqual([
      usageRow("reply"),
      usageRow("scheduled_task"),
    ]);
  });

  it("does a Background Job", async () => {
    const ownerId = await awakeOwnerInWarsaw(120_003);
    fakeAnthropicApi.answer(
      [
        {
          callTool: finishJobToolName,
          input: { result: "You have no trips." },
        },
      ],
      "You do one step of a Background Job"
    );
    fakeAnthropicApi.answer([
      { callTool: startBackgroundJobToolName, input: {} },
      { say: "I am on it." },
    ]);

    await say(120_003, "Summarize my trips in the background");
    await waitForTexts(["I am on it.", "You have no trips."]);

    const usage = await usageOf(ownerId);
    expect(usage.filter(({ task }) => task === "background_job")).toEqual([
      usageRow("background_job"),
    ]);
  });

  it("reads a File", async () => {
    const userId = 120_004;
    const ownerId = await ownerInWarsaw(userId);
    const pdf = await pdfWithPages(1);
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = String(input instanceof Request ? input.url : input);
      return Promise.resolve(
        url.includes("/getFile")
          ? Response.json({ ok: true, result: { file_path: "documents/f" } })
          : new Response(pdf)
      );
    });
    fakeAnthropicApi.answer(
      [{ say: "Notice period: 3 months" }],
      '"type":"document"'
    );
    fakeAnthropicApi.answer([{ say: "The notice period is 3 months." }]);

    await telegramWebhook({
      update_id: 120_004,
      message: {
        message_id: 120_004,
        date: 1_794_000_000,
        chat: { id: userId, type: "private" },
        from: { id: userId, is_bot: false, first_name: "Owner" },
        document: {
          file_id: "pdf-1",
          mime_type: "application/pdf",
          file_size: 500,
        },
      },
    });
    await waitForTexts(["The notice period is 3 months."]);

    expect(
      JSON.stringify(fakeAnthropicApi.calls.at(-1)?.body.messages)
    ).toContain("Notice period: 3 months");
    expect(await usageOf(ownerId)).toEqual([
      usageRow("file_extract"),
      usageRow("reply"),
    ]);
    expect(fakeExtractorModel.doGenerateCalls).toHaveLength(0);
  });

  it("stops at the Owner Cost Limit that its own calls spent", async () => {
    const ownerId = await ownerInWarsaw(120_005);
    const agent = await agentOf(ownerId);
    await agent.setCostLimit("daily", costUsdOfOneCall);
    fakeAnthropicApi.answer([{ say: "Hello" }, { say: "Too much" }]);

    await say(120_005, "hi");
    await vi.waitFor(() => expect(sentTexts()[0]).toBe("Hello"));
    await say(120_005, "again");
    await vi.waitFor(() =>
      expect(sentTexts().at(-1)).toContain(
        "I have reached my daily limit, so I cannot answer now."
      )
    );

    expect(fakeAnthropicApi.calls).toHaveLength(1);
  });

  it("redacts the key when an error of the model repeats it", async () => {
    const ownerId = await ownerInWarsaw(120_006);
    const refused = {
      status: 401,
      errorType: "authentication_error",
      message: `invalid key ${testAnthropicApiKey}`,
    };
    fakeAnthropicApi.answer([refused, refused, refused]);

    await say(120_006, "hi");
    await vi.waitFor(() => expect(sentTexts()).toHaveLength(1));

    const stored = JSON.stringify([
      await rowsOf(ownerId, "SELECT * FROM journal_entries"),
      await rowsOf(ownerId, "SELECT * FROM turn_traces"),
    ]);
    expect(stored).toContain(`invalid key ${redactedMark}`);
    expect(stored).not.toContain(testAnthropicApiKey);
    expect(JSON.stringify(fakeTelegram.sent)).not.toContain(
      testAnthropicApiKey
    );
  });
});

describe("An Instance with Web Search off", { timeout: 30_000 }, () => {
  it("offers no search tool, tells the model so, and says it to the Owner", async () => {
    await ownerInWarsaw(120_010);
    fakeAnthropicApi.answer([{ say: "I cannot search the web." }]);

    await say(120_010, "Search the web for news about Rome");
    await waitForTexts(["I cannot search the web."]);

    expect(toolNamesOfCall(0)).toContain(readPageToolName);
    expect(toolNamesOfCall(0)).not.toContain(searchWebToolName);
    expect(systemTextOfCall(0)).toContain(webSearchOffRule);
    expect(fakeWebSearch.queries).toEqual([]);
  });

  it("offers no search tool in a Scheduled Task and tells the model so", async () => {
    const ownerId = await ownerInWarsaw(120_011);
    fakeAnthropicApi.answer([
      { say: "Hello" },
      { say: "I cannot search the web." },
    ]);

    await say(120_011, "hi");
    await waitForTexts(["Hello"]);
    await fireScheduledTask(ownerId, "Search the news every morning");
    await waitForTexts(["Hello", "I cannot search the web."]);

    expect(toolNamesOfCall(1)).toContain(readPageToolName);
    expect(toolNamesOfCall(1)).not.toContain(searchWebToolName);
    expect(systemTextOfCall(1)).toContain(webSearchOffRule);
  });

  it("offers no search tool in a Job Turn and tells the model so", async () => {
    await awakeOwnerInWarsaw(120_012);
    fakeAnthropicApi.answer(
      [{ callTool: finishJobToolName, input: { result: "No search here." } }],
      "You do one step of a Background Job"
    );
    fakeAnthropicApi.answer([
      { callTool: startBackgroundJobToolName, input: {} },
      { say: "I am on it." },
    ]);

    await say(120_012, "Research hotels in the background");
    await waitForTexts(["I am on it.", "No search here."]);

    const jobCall = fakeAnthropicApi.calls.findIndex(({ body }) =>
      JSON.stringify(body.system).includes(
        "You do one step of a Background Job"
      )
    );
    expect(toolNamesOfCall(jobCall)).not.toContain(searchWebToolName);
    expect(systemTextOfCall(jobCall)).toContain(webSearchOffRule);
  });

  it("keeps the search tool and gives no such rule when Web Search is on", async () => {
    fakeWebSearch.reset();
    await ownerInWarsaw(120_013);
    fakeAnthropicApi.answer([{ say: "Hello" }]);

    await say(120_013, "hi");
    await waitForTexts(["Hello"]);

    expect(toolNamesOfCall(0)).toContain(searchWebToolName);
    expect(systemTextOfCall(0)).not.toContain("Web search is off here");
  });
});
