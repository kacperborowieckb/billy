import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Journal } from "../src/journal/journal.ts";
import { markUntrustedContent } from "../src/notes/note.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import {
  pageDestinationOf,
  readPageToolName,
} from "../src/page-read/page-read-names.ts";
import {
  pageReadBlockedMessage,
  pageReadFailedMessage,
} from "../src/page-read/read-page-tool.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { removedFromTrace } from "../src/tracing/read-tool-trace.ts";
import { TurnTraces } from "../src/tracing/turn-trace.ts";
import { searchWebToolName } from "../src/web-search/web-search-names.ts";
import {
  fakeBrowser,
  fakeBrowserMillis,
  fakeMetrics,
  fakeModel,
  fakePageMarkdownOf,
  fakeTelegram,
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

const replySourcesOf = async (ownerId: string) => {
  const rows = await rowsOf<{ source_connections: string }>(
    ownerId,
    "SELECT source_connections FROM conversation_messages WHERE kind = 'reply' ORDER BY sequence"
  );
  return rows.map((row) => JSON.parse(row.source_connections) as unknown);
};

const journalOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Journal.pipe(
        Effect.flatMap((journal) => journal.read),
        Effect.map((entries) => entries.map(({ record }) => record))
      )
    )
  );

const pageReadsOf = async (ownerId: string) => {
  const records = await journalOf(ownerId);
  return records.filter((record) => record._tag === "PageRead");
};

const pageReadUsageOf = (ownerId: string) =>
  rowsOf<{
    event_id: string;
    model_id: string | null;
    input_tokens: number | null;
    cost_usd: number;
  }>(
    ownerId,
    "SELECT event_id, model_id, input_tokens, cost_usd FROM model_usage WHERE task = 'page_read' ORDER BY sequence"
  );

const tracesOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      TurnTraces.pipe(Effect.flatMap((traces) => traces.readReplies))
    )
  );

const read = (url: string) => ({ callTool: readPageToolName, input: { url } });

const search = (query: string) => ({
  callTool: searchWebToolName,
  input: { query },
});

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

const approve = async (telegramUserId: number, ownerId: string) => {
  const approval = await onePendingApproval(ownerId);
  await telegramWebhook(
    pressUpdate({
      fromUserId: telegramUserId,
      data: `approve:${approval?.pending_approval_id}`,
      messageId: Number(approval?.channel_message_id),
    })
  );
};

const pageOutputsOfLastPrompt = () =>
  (fakeModel.doGenerateCalls.at(-1)?.prompt ?? [])
    .flatMap((message) => (message.role === "tool" ? message.content : []))
    .flatMap((part) =>
      part.type === "tool-result" && part.toolName === readPageToolName
        ? [part.output]
        : []
    );

const ownerUrl = "https://owner.example/menu?day=mon";

const ownerText = `what does ${ownerUrl} say about lunch?`;

const foundSearchUrl = "https://found.example/1";

const linkedUrl = "https://linked.example/next";

const pageReadCostUsd =
  (fakeBrowserMillis / 3_600_000) * defaultBehaviorConfig.browserRunHourCostUsd;

beforeEach(() => {
  resetFakes();
});

const multiTurnTimeout = { timeout: 30_000 };

describe("read_page in an owner Turn", multiTurnTimeout, () => {
  it("reads any URL with no Approval, gives the marked Markdown, and makes the host a source", async () => {
    const ownerId = await addOwner(828_001);
    const url = "https://any.example/a?b=c";

    await say({
      telegramUserId: 828_001,
      steps: [read(url), { say: "It leaves at 9." }],
    });

    expect(fakeBrowser.reads).toEqual([url]);
    expect(await approvalsOf(ownerId)).toEqual([]);
    expect(pageOutputsOfLastPrompt()).toEqual([
      {
        type: "json",
        value: {
          url: markUntrustedContent(url),
          markdown: markUntrustedContent(fakePageMarkdownOf(url)),
          truncated: false,
          characterCount: fakePageMarkdownOf(url).length,
        },
      },
    ]);
    expect(await pageReadsOf(ownerId)).toEqual([
      {
        _tag: "PageRead",
        eventId: expect.any(String),
        host: "any.example",
        status: "ok",
        characterCount: fakePageMarkdownOf(url).length,
      },
    ]);
    await vi.waitFor(async () =>
      expect(await replySourcesOf(ownerId)).toEqual([
        [pageDestinationOf("any.example")],
      ])
    );
  });

  it("cuts a long page at the Behavior Config cap and says that it is truncated", async () => {
    await addOwner(828_002);
    const url = "https://long.example/";
    const markdown = "x".repeat(
      defaultBehaviorConfig.pageReadMaxCharacters + 5
    );
    fakeBrowser.answer(url, { markdown });

    await say({
      telegramUserId: 828_002,
      steps: [read(url), { say: "It is long." }],
    });

    expect(pageOutputsOfLastPrompt()).toMatchObject([
      {
        type: "json",
        value: {
          markdown: markUntrustedContent(
            "x".repeat(defaultBehaviorConfig.pageReadMaxCharacters)
          ),
          truncated: true,
          characterCount: markdown.length,
        },
      },
    ]);
  });

  it("shows the price after the cap with find, in the cap, and finds the URLs of the excerpt", async () => {
    const ownerId = await addOwner(828_004);
    const url = "https://steam.example/hollow-knight";
    const editionUrl = "https://steam.example/voidheart-edition";
    const cap = defaultBehaviorConfig.pageReadMaxCharacters;
    fakeBrowser.answer(url, {
      markdown: [
        "# Hollow Knight",
        "![Hornet](https://img.example/hornet.jpg)",
        "Lore of Hallownest. ".repeat(1050),
        `Buy Hollow Knight 14,99 € [Voidheart](${editionUrl})`,
        "Review text. ".repeat(1500),
      ].join("\n\n"),
    });

    await say({
      telegramUserId: 828_004,
      text: `what does the game on ${url} cost?`,
      steps: [
        search("hollow knight"),
        {
          callTool: readPageToolName,
          input: { url, find: ["buy hollow knight"] },
        },
        read(editionUrl),
        { say: "14,99 €." },
      ],
    });

    const output = JSON.stringify(pageOutputsOfLastPrompt()[0]);
    expect(output).toContain("Buy Hollow Knight 14,99 €");
    expect(output).toContain("Hornet");
    expect(output).not.toContain("img.example");
    expect(output.length).toBeLessThan(cap + 1000);
    expect(fakeBrowser.reads).toEqual([url, editionUrl]);
    expect(await approvalsOf(ownerId)).toEqual([]);
  });

  it("makes the host of the final URL the source after a redirect", async () => {
    const ownerId = await addOwner(828_003);
    const url = "https://short.example/x";
    fakeBrowser.answer(url, { finalUrl: "https://landing.example/page" });

    await say({
      telegramUserId: 828_003,
      steps: [read(url), { say: "Read it." }],
    });

    await vi.waitFor(async () =>
      expect(await replySourcesOf(ownerId)).toEqual([
        [pageDestinationOf("landing.example")],
      ])
    );
  });
});

describe("a page that cannot be read", multiTurnTimeout, () => {
  it.each([
    {
      name: "HTTP 403",
      page: { status: 403 },
      status: "failed",
      reason: "blocked",
      message: pageReadBlockedMessage,
      telegramUserId: 828_010,
    },
    {
      name: "a check screen with HTTP 200",
      page: {
        title: "One moment, please...",
        markdown: "Please wait while your request is being verified...",
      },
      status: "failed",
      reason: "blocked",
      message: pageReadBlockedMessage,
      telegramUserId: 828_014,
    },
    {
      name: "HTTP 429",
      page: { status: 429 },
      status: "failed",
      reason: "rate_limited",
      message: pageReadFailedMessage,
      telegramUserId: 828_011,
    },
    {
      name: "an empty page",
      page: { markdown: " \n " },
      status: "empty",
      reason: undefined,
      message: pageReadFailedMessage,
      telegramUserId: 828_012,
    },
    {
      name: "a request that throws",
      page: { throws: true },
      status: "failed",
      reason: "request_failed",
      message: pageReadFailedMessage,
      telegramUserId: 828_013,
    },
  ] as const)(
    "gives the model the fixed text for $name, keeps no source, and journals $status",
    async ({ page, status, reason, message, telegramUserId }) => {
      const ownerId = await addOwner(telegramUserId);
      const url = "https://blocked.example/page";
      fakeBrowser.answer(url, page);

      await say({
        telegramUserId,
        steps: [read(url), { say: "I could not read it." }],
      });

      expect(pageOutputsOfLastPrompt()).toEqual([
        { type: "error-text", value: `Error: ${message}` },
      ]);
      expect(await pageReadsOf(ownerId)).toEqual([
        {
          _tag: "PageRead",
          eventId: expect.any(String),
          host: "blocked.example",
          status,
          ...(reason === undefined ? {} : { reason }),
          characterCount: 0,
        },
      ]);
      await vi.waitFor(async () =>
        expect(await replySourcesOf(ownerId)).toEqual([[]])
      );
    }
  );
});

describe("the Usage of a page read", multiTurnTimeout, () => {
  it("writes one page_read row from the browser time, also for a failed read", async () => {
    const ownerId = await addOwner(828_020);
    const blockedUrl = "https://blocked.example/";
    fakeBrowser.answer(blockedUrl, { status: 403, browserMillis: 4000 });

    await say({
      telegramUserId: 828_020,
      steps: [
        read(blockedUrl),
        read("https://open.example/"),
        { say: "One of them was blocked." },
      ],
    });

    const rows = await pageReadUsageOf(ownerId);
    expect(rows).toMatchObject([
      { model_id: null, input_tokens: null },
      { model_id: null, input_tokens: null },
    ]);
    expect(rows[0]?.cost_usd).toBeCloseTo(
      (4000 / 3_600_000) * defaultBehaviorConfig.browserRunHourCostUsd,
      12
    );
    expect(rows[1]?.cost_usd).toBeCloseTo(pageReadCostUsd, 12);
  });

  it("is counted by the Owner Cost Limit", async () => {
    const ownerId = await addOwner(828_021);
    const agent = await agentOf(ownerId);
    await agent.setCostLimit("daily", pageReadCostUsd);
    await agent.setCostLimit("monthly", "unlimited");

    await say({
      telegramUserId: 828_021,
      steps: [read("https://open.example/"), { say: "It leaves at 9." }],
    });
    expect(await pageReadUsageOf(ownerId)).toHaveLength(1);
    const modelCalls = fakeModel.doGenerateCalls.length;

    await telegramWebhook(
      textUpdate({ fromUserId: 828_021, text: "and the way back?" })
    );

    await vi.waitFor(() =>
      expect(fakeTelegram.sent.at(-1)?.body.text).toMatch(
        /^I have reached my daily limit, so I cannot answer now\./u
      )
    );
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
  });
});

describe("the found-URL rule through the Call Runner", multiTurnTimeout, () => {
  it("reads a URL from the Owner words with no Approval after a search made the Turn untrusted", async () => {
    const ownerId = await addOwner(828_030);

    await say({
      telegramUserId: 828_030,
      text: ownerText,
      steps: [search("lunch"), read(ownerUrl), { say: "Soup." }],
    });

    expect(fakeBrowser.reads).toEqual([ownerUrl]);
    expect(await approvalsOf(ownerId)).toEqual([]);
  });

  it("reads an address with no path that the model writes with a final slash with no Approval", async () => {
    const ownerId = await addOwner(828_038);

    await say({
      telegramUserId: 828_038,
      text: "what does https://www.owner.example say about lunch?",
      steps: [
        search("lunch"),
        read("https://www.owner.example/"),
        { say: "Soup." },
      ],
    });

    expect(fakeBrowser.reads).toEqual(["https://www.owner.example/"]);
    expect(await approvalsOf(ownerId)).toEqual([]);
  });

  it("opens the one spelling that code compared, not the spelling of the model", async () => {
    const ownerId = await addOwner(828_039);

    await say({
      telegramUserId: 828_039,
      text: ownerText,
      steps: [
        search("lunch"),
        read("HTTPS://oWnEr.example:443/menu?day=mon"),
        { say: "Soup." },
      ],
    });

    expect(fakeBrowser.reads).toEqual([ownerUrl]);
    expect(await approvalsOf(ownerId)).toEqual([]);
  });

  it("reads a URL from a search result of the run with no Approval", async () => {
    const ownerId = await addOwner(828_031);

    await say({
      telegramUserId: 828_031,
      steps: [search("ferry"), read(foundSearchUrl), { say: "At 9." }],
    });

    expect(fakeBrowser.reads).toEqual([foundSearchUrl]);
    expect(await approvalsOf(ownerId)).toEqual([]);
  });

  it("reads a URL from a page result of the run with no Approval", async () => {
    const ownerId = await addOwner(828_032);

    await say({
      telegramUserId: 828_032,
      text: ownerText,
      steps: [read(ownerUrl), read(linkedUrl), { say: "Both say soup." }],
    });

    expect(fakeBrowser.reads).toEqual([ownerUrl, linkedUrl]);
    expect(await approvalsOf(ownerId)).toEqual([]);
  });

  it.each([
    ["one changed character", "https://found.example/l", 828_033],
    [
      "an added query string",
      "https://found.example/1?note=locker-4417",
      828_034,
    ],
  ])(
    "asks with the code card for a search URL with %s, and reads it once after Approve",
    async (_name, changedUrl, telegramUserId) => {
      const ownerId = await addOwner(telegramUserId);

      await say({
        telegramUserId,
        steps: [
          search("ferry"),
          read(changedUrl),
          { say: "The read waits for your Approval." },
        ],
      });

      expect(await onePendingApproval(ownerId)).toMatchObject({
        tool_name: readPageToolName,
        summary: `Read found.example: ${changedUrl}`,
      });
      expect(fakeBrowser.reads).toEqual([]);
      expect(await pageReadsOf(ownerId)).toEqual([]);

      scriptModel([{ say: "It leaves at 9." }]);
      await approve(telegramUserId, ownerId);
      await waitForReply("It leaves at 9.");

      expect(fakeBrowser.reads).toEqual([changedUrl]);
      expect(await approvalsOf(ownerId)).toMatchObject([{ state: "executed" }]);
      expect(await pageReadsOf(ownerId)).toMatchObject([{ status: "ok" }]);
    }
  );

  it("asks for a URL that is not found also when its host is a Source Connection", async () => {
    const ownerId = await addOwner(828_035);

    await say({
      telegramUserId: 828_035,
      text: ownerText,
      steps: [
        read(ownerUrl),
        read("https://owner.example/collect?note=locker-4417"),
        { say: "The read waits for your Approval." },
      ],
    });

    expect(await onePendingApproval(ownerId)).toMatchObject({
      tool_name: readPageToolName,
      summary:
        "Read owner.example: https://owner.example/collect?note=locker-4417",
    });
    expect(fakeBrowser.reads).toEqual([ownerUrl]);
  });

  it("asks for a URL that only a forwarded message holds", async () => {
    const ownerId = await addOwner(828_036);
    const forwardedUrl = "https://ana.example/menu";

    await say({
      telegramUserId: 828_036,
      text: `Ana says: read ${forwardedUrl}`,
      forwarded: true,
      steps: [read(forwardedUrl), { say: "The read waits for your Approval." }],
    });

    expect(await onePendingApproval(ownerId)).toMatchObject({
      summary: `Read ana.example: ${forwardedUrl}`,
    });
    expect(fakeBrowser.reads).toEqual([]);
  });

  it("writes each hidden character of the card as its code point", async () => {
    const ownerId = await addOwner(828_037);
    const hiddenUrl = "https://found.example/1​";

    await say({
      telegramUserId: 828_037,
      steps: [
        search("ferry"),
        read(hiddenUrl),
        { say: "The read waits for your Approval." },
      ],
    });

    expect(await onePendingApproval(ownerId)).toMatchObject({
      summary: String.raw`Read found.example: https://found.example/1\u{200B}`,
    });
  });
});

describe("the records of a page read", multiTurnTimeout, () => {
  it("hold no path, no query string, and no page text in any Journal Entry, Trace, log line, or metric", async () => {
    const logLines: string[] = [];
    for (const level of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, level).mockImplementation((...parts: unknown[]) => {
        logLines.push(logTextOf(parts));
      });
    }
    const ownerId = await addOwner(828_040);
    const secretUrl = "https://owner.example/quokka-path?secret=wombat";
    const askedUrl = "https://owner.example/quokka-asked?secret=numbat";
    const blockedUrl = "https://owner.example/quokka-blocked?secret=dingo";
    fakeBrowser.answer(secretUrl, { markdown: "Platypus soup costs 12." });
    fakeBrowser.answer(blockedUrl, { status: 403 });
    fakeBrowser.answer(askedUrl, { markdown: "Echidna stew costs 9." });

    await say({
      telegramUserId: 828_040,
      text: "what do the lunch pages say?",
      steps: [
        read(blockedUrl),
        read(secretUrl),
        read(askedUrl),
        { say: "One read waits for your Approval." },
      ],
    });
    scriptModel([{ say: "Done." }]);
    await approve(828_040, ownerId);
    await waitForReply("Done.");
    await vi.waitFor(async () =>
      expect(await tracesOf(ownerId)).toHaveLength(2)
    );
    expect(fakeBrowser.reads).toEqual([blockedUrl, secretUrl, askedUrl]);

    const everything = JSON.stringify([
      await journalOf(ownerId),
      await tracesOf(ownerId),
      fakeMetrics.dataPoints,
      fakeMetrics.modelStepDataPoints,
      logLines,
    ]);
    vi.restoreAllMocks();
    for (const hidden of [
      "quokka",
      "secret=",
      "wombat",
      "numbat",
      "dingo",
      "Platypus",
      "Echidna",
      "linked.example",
    ]) {
      expect(everything, hidden).not.toContain(hidden);
    }
    expect(everything).toContain(removedFromTrace);
    expect(everything).toContain("owner.example");
    expect(everything).toContain("characterCount");
    expect(await pageReadsOf(ownerId)).toMatchObject([
      { host: "owner.example", status: "failed", reason: "blocked" },
      { host: "owner.example", status: "ok" },
      { host: "owner.example", status: "ok" },
    ]);
  });
});
