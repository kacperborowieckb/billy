import { runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { Journal } from "../src/journal/journal.ts";
import { readPageToolName } from "../src/page-read/page-read-names.ts";
import { pageWatchLimitMessage } from "../src/trigger/page-watch-limit.ts";
import { triggerToolName } from "../src/trigger/trigger-values.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import { fakeBrowser, fakeTelegram, resetFakes, scriptModel } from "./fakes.ts";
import type { ScriptedModelStep } from "./fakes.ts";
import { everyStoreText, tapApprove } from "./forget-test-agent.ts";
import {
  agentOf,
  approvalsOf,
  press as pressButton,
  pressApprove,
  say,
  toolOutputOf,
} from "./mcp-approval-flow.ts";
import {
  countOf,
  localClockMinutesAgo,
  ownerInWarsaw,
  setQuietHours,
  sqlIn,
} from "./routine-flow.ts";

const multiTurnTimeout = { timeout: 90_000 };

const hourMillis = 60 * 60 * 1000;

const lampUrl = "https://shop.example/lamp?id=7";

const priceScript = `
async function run(api) {
  const found = api.readResult.text.match(/Price: (\\d+) PLN/);
  if (!found) { throw new Error("no price on the page"); }
  const price = Number(found[1]);
  return { values: price < 800 ? [{ key: "under-800", values: { price } }] : [] };
}`;

const setUpInput = {
  op: "set_up",
  label: "Lamp price",
  when: "the lamp costs less than 800 PLN",
  page: { url: lampUrl },
  script: priceScript,
};

const ownerWords = `tell me when the price on ${lampUrl} drops under 800 PLN`;

const pagePrice = (price: number, url = lampUrl) =>
  fakeBrowser.answer(url, { markdown: `# Lamp\n\nPrice: ${price} PLN` });

const lampReads = () => fakeBrowser.reads.filter((url) => url === lampUrl);

const sentTexts = () => fakeTelegram.sent.map(({ body }) => body.text ?? "");

const linesSent = (userId: number, text: string) =>
  fakeTelegram.sent.filter(
    ({ body }) => body.chat_id === userId && body.text?.includes(text)
  );

const buttonsSentWith = (text: string) =>
  JSON.stringify(
    fakeTelegram.sent.find(({ body }) => body.text?.includes(text))?.body
      .reply_markup?.inline_keyboard ?? []
  );

const triggerRowOf = async (ownerId: string) => {
  const [row] = await sqlIn<{
    trigger_id: string;
    state: string;
    next_poll_at: string | null;
    last_checked_at: string | null;
    last_failure: string | null;
  }>(
    ownerId,
    "SELECT trigger_id, state, next_poll_at, last_checked_at, last_failure FROM triggers"
  );
  return row;
};

const watchIdOf = async (ownerId: string) => {
  const row = await triggerRowOf(ownerId);
  return row?.trigger_id ?? "";
};

const lastFailureOf = async (ownerId: string) => {
  const row = await triggerRowOf(ownerId);
  return row?.last_failure;
};

const stateOf = async (ownerId: string) => {
  const row = await triggerRowOf(ownerId);
  return row?.state;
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

const askForPageWatch = async (
  userId: number,
  steps: readonly ScriptedModelStep[] = [
    { callTool: triggerToolName, input: setUpInput },
  ]
) => {
  scriptModel([...steps, { say: "Tap the card." }]);
  await say(userId, ownerWords, fakeTelegram.sent.length);
};

const startPageWatch = async (userId: number, ownerId: string) => {
  await askForPageWatch(userId);
  await press(userId, await pendingCardOf(ownerId, "start_watch"));
  await advanceUntil(async () => {
    const row = await triggerRowOf(ownerId);
    expect(row?.last_checked_at).not.toBeNull();
  });
  return await watchIdOf(ownerId);
};

const warsawHourOf = (millis: number) =>
  Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Warsaw",
      hour: "numeric",
      hourCycle: "h23",
    }).format(millis)
  );

const startAtNextWarsawMorning = () => {
  const now = Date.now();
  const hoursAhead = Array.from({ length: 24 }, (_, hour) => hour + 1).find(
    (hour) => warsawHourOf(now + hour * hourMillis) === 9
  );
  vi.setSystemTime(now + (hoursAhead ?? 0) * hourMillis);
};

const checkedAfterAnHour = async (ownerId: string) => {
  const before = await triggerRowOf(ownerId);
  const reads = fakeBrowser.reads.length;
  vi.setSystemTime(Date.now() + hourMillis);
  await advanceUntil(async () => {
    const row = await triggerRowOf(ownerId);
    expect(row?.next_poll_at).not.toBe(before?.next_poll_at);
    expect(fakeBrowser.reads.length).toBeGreaterThan(reads);
  });
};

const seedPageWatch = async (
  ownerId: string,
  index: number,
  state: "active" | "paused"
) => {
  await sqlIn(
    ownerId,
    `INSERT INTO triggers (trigger_id, owner_id, state, version, trust_level, source_event_id, created_at, watched_tracker_ids, watches_notes, watches_file_extracts) VALUES (?, ?, ?, 1, 'owner', 'setup', '2026-12-10T10:00:00.000Z', '[]', 0, 0)`,
    `watch-seeded-${index}`,
    ownerId,
    state
  );
  await sqlIn(
    ownerId,
    `INSERT INTO trigger_versions (trigger_id, version, label, when_line, goal, script, sources, dry_run_matches, ends_at, created_at, read) VALUES (?, 1, ?, 'it changes', 'tell me', 'async function run() { return { values: [] }; }', '{}', '[]', '2099-01-01T00:00:00.000Z', '2026-12-10T10:00:00.000Z', ?)`,
    `watch-seeded-${index}`,
    `Seeded ${index}`,
    JSON.stringify({ kind: "page", url: `https://a.example/${index}` })
  );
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

const checkPageReadsOf = async (ownerId: string, watchId: string) => {
  const records = await journalOf(ownerId);
  return records.filter(
    (record) =>
      record._tag === "PageRead" &&
      record.eventId === `trigger-check:${watchId}`
  );
};

describe("A watch over a web page", () => {
  beforeEach(resetFakes);
  useFakeClock();

  it(
    "shows the page on the card, reads it each hour, and fires once, untrusted, when the condition becomes true",
    multiTurnTimeout,
    async () => {
      startAtNextWarsawMorning();
      const ownerId = await ownerInWarsaw(4801);
      pagePrice(900);

      await askForPageWatch(4801);
      const card = await pendingCardOf(ownerId, "start_watch");

      expect(card.owner_summary).toBe(
        'Watch "Lamp price": tell you when the lamp costs less than 800 PLN?'
      );
      expect(card.owner_details).toContain(
        "Billy reads a page from shop.example:"
      );
      expect(card.owner_details).toContain(`- ${lampUrl}`);
      expect(card.owner_details).toContain("It checks about every hour.");
      expect(card.owner_details).toContain("Right now: no match.");
      expect(lampReads()).toHaveLength(1);

      await press(4801, card);
      expect(sentTexts().at(-1)).toContain('I watch "Lamp price" now');
      await advanceUntil(() => expect(lampReads()).toHaveLength(2));
      const watchId = await watchIdOf(ownerId);
      expect(await checkPageReadsOf(ownerId, watchId)).toEqual([]);

      pagePrice(750);
      scriptModel([{ say: "The lamp costs 750 PLN now." }]);
      await checkedAfterAnHour(ownerId);
      await advanceUntil(() =>
        expect(sentTexts().join("\n")).toContain("The lamp costs 750 PLN now.")
      );

      const [fire] = await sqlIn<{ trust_level: string }>(
        ownerId,
        "SELECT trust_level FROM trigger_fires"
      );
      expect(fire).toEqual({ trust_level: "untrusted" });
      const [writeBack] = await sqlIn<{ source_connections: string }>(
        ownerId,
        "SELECT source_connections FROM conversation_messages WHERE kind = 'write_back'"
      );
      expect(writeBack?.source_connections).toBe(
        JSON.stringify(["page:shop.example"])
      );
      expect(await checkPageReadsOf(ownerId, watchId)).toEqual([
        {
          _tag: "PageRead",
          eventId: `trigger-check:${watchId}`,
          host: "shop.example",
          status: "ok",
          characterCount: "# Lamp\n\nPrice: 750 PLN".length,
        },
      ]);
      const traces = await sqlIn<{ record: string }>(
        ownerId,
        "SELECT record FROM turn_traces WHERE result = 'trigger_check_fired'"
      );
      expect(traces).toHaveLength(1);
      expect(traces[0]?.record).toContain('"read":"page shop.example"');
      expect(traces[0]?.record).not.toContain("lamp?id=7");

      await checkedAfterAnHour(ownerId);
      await checkedAfterAnHour(ownerId);
      expect(await countOf(ownerId, "trigger_fires")).toBe(1);

      const [usage] = await sqlIn<{ cost_usd: number }>(
        ownerId,
        "SELECT cost_usd FROM model_usage WHERE task = 'trigger_check'"
      );
      expect(
        await countOf(ownerId, "model_usage WHERE task = 'trigger_check'")
      ).toBe(1);
      expect(usage?.cost_usd).toBeGreaterThan(
        defaultBehaviorConfig.scriptRunCostUsd
      );
    }
  );

  it(
    "never fires on a Script throw or a blocked page, says so after a day, and pauses after 3 days",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4802);
      await setQuietHours(
        ownerId,
        localClockMinutesAgo(-470),
        localClockMinutesAgo(-480)
      );
      pagePrice(750);
      const watchId = await startPageWatch(4802, ownerId);
      expect(await countOf(ownerId, "trigger_fire_keys")).toBe(1);

      fakeBrowser.answer(lampUrl, { markdown: "# Lamp\n\nOut of stock" });
      await checkedAfterAnHour(ownerId);
      await advanceUntil(async () =>
        expect(await lastFailureOf(ownerId)).toBe("script_threw")
      );
      expect(await stateOf(ownerId)).toBe("active");

      fakeBrowser.answer(lampUrl, { status: 403, title: "Access denied" });
      await checkedAfterAnHour(ownerId);
      await advanceUntil(async () =>
        expect(await lastFailureOf(ownerId)).toBe("page_unread")
      );
      expect(await countOf(ownerId, "trigger_fires")).toBe(0);
      expect(await countOf(ownerId, "trigger_fire_keys")).toBe(1);
      const failed = await checkPageReadsOf(ownerId, watchId);
      expect(failed.at(-1)).toMatchObject({
        status: "failed",
        reason: "blocked",
        host: "shop.example",
      });

      const dayLine = 'I could not check "Lamp price" since yesterday.';
      expect(linesSent(4802, dayLine)).toHaveLength(0);
      vi.setSystemTime(Date.now() + 23 * hourMillis);
      await checkedAfterAnHour(ownerId);
      await advanceUntil(() =>
        expect(linesSent(4802, dayLine)).toHaveLength(1)
      );
      expect(await stateOf(ownerId)).toBe("active");

      const pauseLine =
        'I stopped watching "Lamp price": my check stopped working.';
      vi.setSystemTime(Date.now() + 48 * hourMillis);
      await checkedAfterAnHour(ownerId);
      await advanceUntil(() =>
        expect(linesSent(4802, pauseLine)).toHaveLength(1)
      );
      expect(buttonsSentWith(pauseLine)).toContain("Fix it");
      expect(buttonsSentWith(pauseLine)).not.toContain("Stop");
      expect(await stateOf(ownerId)).toBe("paused");
      expect(linesSent(4802, dayLine)).toHaveLength(1);

      const reads = lampReads().length;
      pagePrice(700);
      vi.setSystemTime(Date.now() + 3 * hourMillis);
      await advanceUntil(() => expect(sentTexts().at(-1)).toContain(pauseLine));
      expect(lampReads()).toHaveLength(reads);
      expect(await countOf(ownerId, "trigger_fires")).toBe(0);

      await pressButton(4802, `undo:f${watchId}`, 1);
      await advanceUntil(() =>
        expect(sentTexts().at(-1)).toContain('To fix "Lamp price"')
      );
    }
  );

  it.each([
    ["an empty page", 4803, { markdown: "" }],
    [
      "a check screen",
      4829,
      {
        title: "One moment, please...",
        markdown:
          "Please wait while your request is being verified...\n\nPrice: 1 PLN",
      },
    ],
  ] as const)(
    "recovers after %s with no fire for a value that it already told",
    multiTurnTimeout,
    async (_name, telegramUserId, unread) => {
      const ownerId = await ownerInWarsaw(telegramUserId);
      pagePrice(750);
      await startPageWatch(telegramUserId, ownerId);

      fakeBrowser.answer(lampUrl, unread);
      await checkedAfterAnHour(ownerId);
      await advanceUntil(async () =>
        expect(await lastFailureOf(ownerId)).toBe("page_unread")
      );

      pagePrice(750);
      await checkedAfterAnHour(ownerId);
      await advanceUntil(async () =>
        expect(await lastFailureOf(ownerId)).toBeNull()
      );
      expect(await countOf(ownerId, "trigger_fires")).toBe(0);
    }
  );

  it(
    "makes no card for a page that cannot be read now, and gives the model the reason",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4804);
      fakeBrowser.answer(lampUrl, { status: 403, title: "Access denied" });

      await askForPageWatch(4804);
      await advanceUntil(() =>
        expect(sentTexts().at(-1)).toContain("Tap the card.")
      );

      expect(await countOf(ownerId, "triggers")).toBe(0);
      expect(await approvalsOf(ownerId)).toEqual([]);
      expect(toolOutputOf(triggerToolName)).toContain(
        "The page could not be read (blocked)."
      );
    }
  );

  it(
    "asks to look before it reads a URL that the model wrote after it read a page, and reads a found URL at once",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4805);
      const listUrl = "https://shop.example/lamps";
      const writtenUrl = `${lampUrl}&note=passport`;
      pagePrice(750, writtenUrl);

      await askForPageWatch(4805, [
        { callTool: readPageToolName, input: { url: listUrl } },
        {
          callTool: triggerToolName,
          input: { ...setUpInput, page: { url: writtenUrl } },
        },
      ]);
      const lookCard = await pendingCardOf(ownerId, "look_for_watch");

      expect(lookCard.owner_summary).toBe(
        'Look at shop.example now, to set up the watch "Lamp price"?'
      );
      expect(lookCard.owner_details).toContain(`- ${writtenUrl}`);
      expect(fakeBrowser.reads).toEqual([listUrl]);

      await press(4805, lookCard);
      const startCard = await pendingCardOf(ownerId, "start_watch");
      expect(fakeBrowser.reads).toEqual([listUrl, writtenUrl]);
      expect(startCard.owner_details).toContain("price 750");
    }
  );

  it(
    "reads a URL that a page result found with no Look card",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4808);
      const listUrl = "https://shop.example/lamps";
      const foundUrl = "https://linked.example/next";
      pagePrice(750, foundUrl);
      await askForPageWatch(4808, [
        { callTool: readPageToolName, input: { url: listUrl } },
        {
          callTool: triggerToolName,
          input: { ...setUpInput, label: "Found", page: { url: foundUrl } },
        },
      ]);
      await advanceUntil(() =>
        expect(fakeBrowser.reads).toEqual([listUrl, foundUrl])
      );
      const card = await pendingCardOf(ownerId, "start_watch");
      expect(card.owner_summary).toContain('"Found"');
      expect(card.owner_details).toContain(`- ${foundUrl}`);
    }
  );

  it(
    "matches a price after the cap of read_page in the same text that read_page shows with find",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4837);
      fakeBrowser.answer(lampUrl, {
        markdown: `# Lamp\n\n${"Other lamps. ".repeat(3000)}\n\nPrice: ![PLN flag](https://img.example/pln.png) 700 PLN`,
      });

      await askForPageWatch(4837, [
        {
          callTool: readPageToolName,
          input: { url: lampUrl, find: ["price:"] },
        },
        {
          callTool: triggerToolName,
          input: {
            ...setUpInput,
            script: priceScript.replace("Price: ", "Price: PLN flag "),
          },
        },
      ]);
      const card = await pendingCardOf(ownerId, "start_watch");

      expect(toolOutputOf(readPageToolName)).toContain(
        "Price: PLN flag 700 PLN"
      );
      expect(card.owner_details).toContain("- price 700");
    }
  );

  it(
    "makes no card for an 11th active page watch, nor for a resume over the cap",
    multiTurnTimeout,
    async () => {
      const ownerId = await ownerInWarsaw(4806);
      pagePrice(900);
      await Promise.all(
        Array.from({ length: 11 }, (_, index) =>
          seedPageWatch(ownerId, index, index < 10 ? "active" : "paused")
        )
      );

      await askForPageWatch(4806);
      await advanceUntil(() =>
        expect(sentTexts().at(-1)).toContain("Tap the card.")
      );
      expect(toolOutputOf(triggerToolName)).toContain(pageWatchLimitMessage);
      expect(await countOf(ownerId, "triggers")).toBe(11);
      expect(lampReads()).toHaveLength(0);

      scriptModel([
        {
          callTool: triggerToolName,
          input: { op: "resume", watchId: "watch-seeded-10" },
        },
        { say: "I cannot resume it." },
      ]);
      await say(4806, "resume Seeded 10", fakeTelegram.sent.length);
      await advanceUntil(() =>
        expect(sentTexts().at(-1)).toContain("I cannot resume it.")
      );
      expect(toolOutputOf(triggerToolName)).toContain(pageWatchLimitMessage);
      expect(await approvalsOf(ownerId)).toEqual([]);
    }
  );

  it(
    "forgets the page URL, Fire keys, values, and check Traces of a watch",
    multiTurnTimeout,
    async () => {
      startAtNextWarsawMorning();
      const ownerId = await ownerInWarsaw(4807);
      pagePrice(900);
      const watchId = await startPageWatch(4807, ownerId);
      pagePrice(750);
      scriptModel([{ say: "The lamp costs 750 PLN now." }]);
      await checkedAfterAnHour(ownerId);
      await advanceUntil(() =>
        expect(sentTexts().join("\n")).toContain("The lamp costs 750 PLN now.")
      );

      scriptModel([
        {
          callTool: forgetPreviewToolName,
          input: { noteIds: [], profileEntryIds: [], watchIds: [watchId] },
        },
        { say: "Tap Approve to delete it." },
      ]);
      await say(4807, "forget the lamp watch", fakeTelegram.sent.length);
      const card = await advanceUntil(async () => {
        const rows = await sqlIn<{
          pending_approval_id: string;
          channel_message_id: string;
        }>(
          ownerId,
          "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'forget_plan' AND state = 'pending' AND channel_message_id IS NOT NULL"
        );
        expect(rows).toHaveLength(1);
        return rows[0] as NonNullable<(typeof rows)[number]>;
      });
      await tapApprove(4807, {
        pendingApprovalId: card.pending_approval_id,
        messageId: Number(card.channel_message_id),
      });
      await advanceUntil(() =>
        expect(sentTexts().at(-1)).toContain("I emptied my records")
      );

      const counts = await Promise.all(
        [
          "triggers",
          "trigger_versions",
          "trigger_fire_keys",
          "trigger_fires",
        ].map((table) => countOf(ownerId, table))
      );
      expect(counts).toEqual([0, 0, 0, 0]);
      const traces = await sqlIn(
        ownerId,
        "SELECT event_id FROM turn_traces WHERE result LIKE 'trigger%'"
      );
      expect(traces).toEqual([]);
      const storeTexts = await everyStoreText(ownerId);
      const stored = storeTexts.join("\n");
      expect(stored).not.toContain("lamp?id=7");
      expect(stored).not.toContain("750 PLN");
    }
  );
});
