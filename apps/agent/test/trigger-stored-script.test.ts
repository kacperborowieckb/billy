import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { calendarCatalogEntry } from "../control/mcp-flow/calendar-profile-entry.ts";
import { fakeCalendarTools } from "../control/mcp-flow/fake-calendar-tools.ts";
import { answerCalendarTool } from "../control/mcp-flow/fake-calendar.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { forgetPreviewToolName } from "../src/forget/forget-preview-tool.ts";
import { Notes } from "../src/notes/notes.ts";
import { triggerToolName } from "../src/trigger/trigger-values.ts";
import { rowsOf } from "./device-client.ts";
import {
  fakeMcpServer,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { everyStoreText, tapApprove } from "./forget-test-agent.ts";
import {
  agentOf,
  approvalsOf,
  pressApprove,
  say,
} from "./mcp-approval-flow.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { quietHoursAndBriefLaterToday } from "./quiet-hours-setup.ts";
import { ringAlarm } from "./trigger-flow.ts";
import { expectWakeReasons } from "./wake-reason-rows.ts";

const calendar = calendarCatalogEntry.catalogId;
const timeout = { timeout: 60_000 };

const waitFor = <Value>(check: () => Value | Promise<Value>) =>
  vi.waitFor(check, { timeout: 20_000, interval: 50 });

const yogaCondition = `
async function run(api) {
  const notes = await api.notes();
  return {
    values: notes
      .filter((note) => note.text.startsWith("Yoga"))
      .map((note) => ({ key: note.id, values: { title: note.text } })),
  };
}`;

const actScript = (title: string) => `
async function run(api) {
  if (api.fire.values.title.includes("break")) {
    throw new Error("broken");
  }
  return {
    values: [],
    intents: [{
      tool: "call_mcp_tool",
      input: {
        connection: "${calendar}",
        tool: "create_event",
        arguments: {
          summary: ${title},
          startTime: "2031-03-04T18:00:00",
          endTime: "2031-03-04T19:00:00",
        },
      },
    }],
  };
}`;

const titleBound = (values: readonly string[]) => [
  {
    connection: calendar,
    tool: "create_event",
    bounds: { summary: { values } },
  },
];

const watchInput = {
  op: "set_up",
  label: "Yoga",
  when: "a yoga note arrives",
  sources: { notes: true },
  script: yogaCondition,
  act: {
    script: actScript("api.fire.values.title"),
    tools: titleBound(["Yoga"]),
  },
};

interface CardRow extends Record<string, SqlStorageValue> {
  pending_approval_id: string;
  state: string;
  owner_summary: string | null;
  owner_details: string | null;
  channel_message_id: string | null;
}

const pendingCardOf = (ownerId: string) =>
  waitFor(async () => {
    const cards = ((await approvalsOf(ownerId)) as unknown as CardRow[]).filter(
      ({ state, channel_message_id }) =>
        state === "pending" && channel_message_id !== null
    );
    expect(cards).toHaveLength(1);
    return cards[0] as CardRow;
  });

const ownerWithCalendar = async (telegramUserId: number) => {
  const ownerId = await ownerInWarsaw(telegramUserId);
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(quietHoursAndBriefLaterToday("Europe/Warsaw"))
  );
  await env.MCP_HUB.getByName(ownerId).addConnection(
    calendar,
    defaultBehaviorConfig.mcpConnectTimeoutMillis
  );
  return ownerId;
};

const askForWatch = async (
  telegramUserId: number,
  ownerId: string,
  input: Record<string, unknown>
) => {
  scriptModel([
    { callTool: triggerToolName, input },
    { say: "Tap the button." },
  ]);
  await say(
    telegramUserId,
    "when I note yoga, put it in my calendar",
    fakeTelegram.sent.length
  );
  return pendingCardOf(ownerId);
};

const approve = async (telegramUserId: number, card: CardRow) => {
  const sentBefore = fakeTelegram.sent.length;
  scriptModel([{ say: "Done." }]);
  await pressApprove(telegramUserId, card as never);
  await waitFor(() =>
    expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore)
  );
};

const startYogaWatch = async (telegramUserId: number, ownerId: string) => {
  await approve(
    telegramUserId,
    await askForWatch(telegramUserId, ownerId, watchInput)
  );
};

const seedNote = async (ownerId: string, text: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* seedEffect() {
        const notes = yield* Notes;
        yield* notes.capture({
          text,
          source: {
            eventId: `seed-${text}`,
            channel: "telegram",
            conversationId: "1",
            channelMessageId: "1",
            trustLevel: "owner",
          },
        });
      })
    )
  );

const fireOn = async (ownerId: string, noteText: string) => {
  const sentBefore = fakeTelegram.sent.length;
  await seedNote(ownerId, noteText);
  await ringAlarm(ownerId);
  await waitFor(() =>
    expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore)
  );
  return fakeTelegram.sent.slice(sentBefore);
};

const createdSummaries = () =>
  fakeMcpServer.calls
    .filter(({ tool }) => tool === "create_event")
    .map(
      ({ arguments: args }) => (args as { readonly summary?: string }).summary
    );

const scriptStateOf = (ownerId: string) =>
  rowsOf<{ state: string; version: number; trigger_id: string | null }>(
    ownerId,
    "SELECT state, version, trigger_id FROM stored_scripts"
  );

const watchIdOf = async (ownerId: string) => {
  const [row] = await rowsOf<{ trigger_id: string }>(
    ownerId,
    "SELECT trigger_id FROM triggers"
  );
  return row?.trigger_id ?? "";
};

beforeEach(() => {
  resetFakes();
  fakeMcpServer.useTools(fakeCalendarTools);
  fakeMcpServer.answerWith(answerCalendarTool);
});

describe("a Trigger fire that starts a Stored Script", timeout, () => {
  it("shows the manifest on the card, and a fire runs the Stored Script with no Trigger Turn and no model call", async () => {
    const ownerId = await ownerWithCalendar(9141);

    const card = await askForWatch(9141, ownerId, watchInput);

    expect(card.owner_summary).toBe(
      'Watch "Yoga": when a yoga note arrives, change Google Calendar create_event (title Yoga)?'
    );
    expect(card.owner_details).toContain(
      "When it finds something new: code runs a Stored Script on it, with no AI model, and you get one message."
    );
    expect(card.owner_details).toContain(
      "- Google Calendar create_event (title Yoga)"
    );

    await approve(9141, card);
    const watchId = await watchIdOf(ownerId);
    expect(await scriptStateOf(ownerId)).toEqual([
      { state: "active", version: 1, trigger_id: watchId },
    ]);
    const modelCalls = fakeModel.doGenerateCalls.length;

    const sent = await fireOn(ownerId, "Yoga");

    expect(sent.map(({ body }) => body.text).join("\n")).toContain(
      '"Yoga" ran.'
    );
    expect(createdSummaries()).toEqual(["Yoga"]);
    await expectWakeReasons(ownerId, "trigger", ["work_done"]);
    expect(fakeModel.doGenerateCalls.length).toBe(modelCalls);
    const buttons = sent.flatMap(
      ({ body }) =>
        body.reply_markup?.inline_keyboard
          .flat()
          .map(({ callback_data }) => callback_data ?? "") ?? []
    );
    expect(buttons.some((data) => data.startsWith("undo:"))).toBe(true);
    const traces = await rowsOf<{ task: string; result: string }>(
      ownerId,
      "SELECT json_extract(record, '$.task') AS task, result FROM turn_traces WHERE json_extract(record, '$.task') IN ('trigger', 'stored_script_run')"
    );
    expect(traces).toEqual([
      { task: "stored_script_run", result: "stored_script_ran" },
    ]);
  });

  it("sends one plain line when the Stored Script fails on a fire, and keeps the stored Fire key", async () => {
    const ownerId = await ownerWithCalendar(9142);
    await startYogaWatch(9142, ownerId);
    const modelCalls = fakeModel.doGenerateCalls.length;

    const sent = await fireOn(ownerId, "Yoga break");

    expect(sent.map(({ body }) => body.text)).toEqual([
      '"Yoga" did not run as approved: its Script failed, so it changed nothing.',
    ]);
    expect(createdSummaries()).toEqual([]);
    expect(fakeModel.doGenerateCalls.length).toBe(modelCalls);
    const keys = await rowsOf<{ total: number }>(
      ownerId,
      "SELECT count(*) AS total FROM trigger_fire_keys"
    );
    expect(keys).toEqual([{ total: 1 }]);
    await expectWakeReasons(ownerId, "trigger", ["failed"]);
    const sentBefore = fakeTelegram.sent.length;
    await ringAlarm(ownerId);
    expect(fakeTelegram.sent.length).toBe(sentBefore);
  });

  it("refuses an Intent outside the manifest on a fire, with one plain line", async () => {
    const ownerId = await ownerWithCalendar(9143);
    await startYogaWatch(9143, ownerId);

    const sent = await fireOn(ownerId, "Yoga with a wire of 500 PLN");

    expect(sent.map(({ body }) => body.text)).toEqual([
      '"Yoga" did not run as approved: it asked for a change that its card does not allow, so it changed nothing.',
    ]);
    expect(createdSummaries()).toEqual([]);
  });

  it("makes a new Trigger version and a new Stored Script version on a change, with a card", async () => {
    const ownerId = await ownerWithCalendar(9144);
    await startYogaWatch(9144, ownerId);
    const watchId = await watchIdOf(ownerId);

    const card = await askForWatch(9144, ownerId, {
      op: "change",
      watchId,
      act: {
        script: actScript('"Pilates"'),
        tools: titleBound(["Pilates"]),
      },
    });

    expect(card.owner_summary).toBe(
      'Change the watch "Yoga": when a yoga note arrives, change Google Calendar create_event (title Pilates)?'
    );
    expect(card.owner_details).toContain(
      "- On a match it changes: was Google Calendar create_event (title Yoga), now Google Calendar create_event (title Pilates)."
    );
    expect(card.owner_details).toContain("- The Stored Script itself is new.");
    expect(await scriptStateOf(ownerId)).toEqual([
      { state: "active", version: 1, trigger_id: watchId },
    ]);

    await approve(9144, card);

    expect(await scriptStateOf(ownerId)).toEqual([
      { state: "active", version: 2, trigger_id: watchId },
    ]);
    const [trigger] = await rowsOf<{ version: number }>(
      ownerId,
      "SELECT version FROM triggers"
    );
    expect(trigger?.version).toBe(2);
    await fireOn(ownerId, "Yoga");
    expect(createdSummaries()).toEqual(["Pilates"]);
  });

  it("removes the Stored Script of a watch when the Owner forgets the watch", async () => {
    const ownerId = await ownerWithCalendar(9145);
    await startYogaWatch(9145, ownerId);
    await fireOn(ownerId, "Yoga");
    const watchId = await watchIdOf(ownerId);
    scriptModel([
      {
        callTool: forgetPreviewToolName,
        input: { noteIds: [], profileEntryIds: [], watchIds: [watchId] },
      },
      { say: "Tap Approve to delete it." },
    ]);
    await say(9145, "forget the yoga watch", fakeTelegram.sent.length);
    const plan = await waitFor(async () => {
      const rows = await rowsOf<{
        pending_approval_id: string;
        channel_message_id: string;
      }>(
        ownerId,
        "SELECT pending_approval_id, channel_message_id FROM pending_approvals WHERE kind = 'forget_plan' AND state = 'pending' AND channel_message_id IS NOT NULL"
      );
      expect(rows).toHaveLength(1);
      return rows[0] as NonNullable<(typeof rows)[number]>;
    });

    await tapApprove(9145, {
      pendingApprovalId: plan.pending_approval_id,
      messageId: Number(plan.channel_message_id),
    });
    await waitFor(() =>
      expect(fakeTelegram.sent.at(-1)?.body.text).toContain(
        "I emptied my records"
      )
    );

    const counts = await rowsOf<{ total: number }>(
      ownerId,
      "SELECT (SELECT count(*) FROM stored_scripts) + (SELECT count(*) FROM stored_script_versions) + (SELECT count(*) FROM stored_script_runs) AS total"
    );
    expect(counts).toEqual([{ total: 0 }]);
    const rows = await everyStoreText(ownerId);
    const rowsWithAct = rows.filter((row) =>
      row.includes("api.fire.values.title")
    );
    const rowsThatKeepTheWatchSetUp = rows.filter((row) =>
      row.includes("note.text.startsWith")
    );
    expect(rowsWithAct.map((row) => row.slice(0, 40))).toEqual(
      rowsThatKeepTheWatchSetUp.map((row) => row.slice(0, 40))
    );
  });
});
