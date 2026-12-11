import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { calendarCatalogEntry } from "../control/mcp-flow/calendar-profile-entry.ts";
import { fakeCalendarTools } from "../control/mcp-flow/fake-calendar-tools.ts";
import { answerCalendarTool } from "../control/mcp-flow/fake-calendar.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { captureNoteToolName } from "../src/notes/capture-note-tool.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import {
  fakeMcpServer,
  fakeTelegram,
  fakeTelegramMessageIdAt,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import {
  agentOf,
  approvalsOf,
  mcpCallOf,
  pendingProposals,
  say,
} from "./mcp-approval-flow.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { quietHoursAndBriefLaterToday } from "./quiet-hours-setup.ts";
import { pressUpdate, telegramWebhook } from "./telegram-requests.ts";
import { multiTurnTimeout, startWatch } from "./trigger-flow.ts";

const changeLimit = defaultBehaviorConfig.maxUnaskedChangesPerRun;

const createEvent = (summary: string, extra: Record<string, unknown> = {}) =>
  mcpCallOf(calendarCatalogEntry.catalogId, "create_event", {
    summary,
    startTime: "2031-03-04T18:00:00",
    endTime: "2031-03-04T19:00:00",
    ...extra,
  });

const argumentOfCalls = (tool: string, name: string) =>
  fakeMcpServer.calls
    .filter((call) => call.tool === tool)
    .map(({ arguments: args }) => (args as Record<string, unknown>)[name]);

const createdSummaries = () => argumentOfCalls("create_event", "summary");

const deletedEventIds = () =>
  fakeMcpServer.callParams
    .filter(
      ({ name, inputResponses }) =>
        name === "delete_event" && inputResponses !== undefined
    )
    .map(({ arguments: args }) => args?.["eventId"]);

const ownerWithCalendar = async (telegramUserId: number) => {
  const ownerId = await ownerInWarsaw(telegramUserId);
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(quietHoursAndBriefLaterToday("Europe/Warsaw"))
  );
  await env.MCP_HUB.getByName(ownerId).addConnection(
    calendarCatalogEntry.catalogId,
    defaultBehaviorConfig.mcpConnectTimeoutMillis
  );
  scriptModel([{ say: "Hi." }]);
  await say(telegramUserId, "hi", fakeTelegram.sent.length);
  return ownerId;
};

const runScheduledTask = async (ownerId: string) => {
  const sentBefore = fakeTelegram.sent.length;
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* seedEffect() {
        const schedules = yield* Schedules;
        yield* schedules.set({
          action: { _tag: "RunPrompt", prompt: "Plan my evening" },
          setBy: "owner",
          dueAt: DateTime.subtract(yield* DateTime.now, { seconds: 5 }),
          sourceEventId: "seed-run-prompt",
        });
      })
    )
  );
  await runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.fireDueSchedules()
  );
  await vi.waitFor(
    () => expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore),
    { timeout: 10_000 }
  );
  return sentBefore;
};

const undoButtonsAt = (index: number) =>
  fakeTelegram.sent[index]?.body.reply_markup?.inline_keyboard.map(
    ([button]) => button?.callback_data
  );

const pressUndo = async (
  telegramUserId: number,
  receiptItemId: string,
  sentIndex: number
) => {
  await telegramWebhook(
    pressUpdate({
      fromUserId: telegramUserId,
      data: `undo:${receiptItemId}`,
      messageId: fakeTelegramMessageIdAt(sentIndex),
    })
  );
  await vi.waitFor(() => expect(deletedEventIds()).toHaveLength(1), {
    timeout: 10_000,
  });
};

beforeEach(() => {
  resetFakes();
  fakeMcpServer.useTools(fakeCalendarTools);
  fakeMcpServer.answerWith(answerCalendarTool);
  fakeMcpServer.speakModernEra(true);
});

describe(
  "an Undoable change in a Scheduled Task Turn",
  multiTurnTimeout,
  () => {
    it("runs with no tap, sends the Receipt with an Undo button under the message, and the Undo deletes the event", async () => {
      const ownerId = await ownerWithCalendar(9301);
      scriptModel([createEvent("Yoga"), { say: "I added yoga." }]);

      const sentIndex = await runScheduledTask(ownerId);

      expect(createdSummaries()).toEqual(["Yoga"]);
      expect(fakeTelegram.sent[sentIndex]?.body.text).toMatch(
        /^I added yoga\.\n\nDone: /u
      );
      expect(undoButtonsAt(sentIndex)).toEqual(["undo:u1"]);
      expect(await approvalsOf(ownerId)).toEqual([]);

      await pressUndo(9301, "u1", sentIndex);

      expect(deletedEventIds()).toEqual(["new-yoga"]);
    });

    it("stops at the change limit, and the next change and a change with guests become Proposals", async () => {
      const ownerId = await ownerWithCalendar(9302);
      const summaries = Array.from(
        { length: changeLimit + 1 },
        (_, index) => `Class ${index + 1}`
      );
      scriptModel([
        {
          callTools: [
            ...summaries.map((summary) => createEvent(summary)),
            createEvent("Dinner", { attendeeEmails: ["ana@example.com"] }),
          ].map(({ callTool, input }) => ({ tool: callTool, input })),
        },
        { say: "I planned your evening." },
      ]);

      await runScheduledTask(ownerId);

      expect(createdSummaries()).toEqual(summaries.slice(0, changeLimit));
      await pendingProposals(ownerId, 2);
    });
  }
);

describe("an Undoable change in a Trigger Turn", multiTurnTimeout, () => {
  it("runs with no tap, sends the Receipt with an Undo button under the message, and the Undo deletes the event", async () => {
    const ownerId = await ownerWithCalendar(9303);
    await startWatch(9303, ownerId);
    const sentBefore = fakeTelegram.sent.length;
    scriptModel([
      { callTool: captureNoteToolName, input: { text: "invoice from Acme" } },
      { say: "Noted." },
      createEvent("Pay Acme"),
      { say: "Acme sent an invoice. I added a slot to pay it." },
    ]);

    await say(9303, "note: invoice from Acme", sentBefore);
    const triggerIndex = await vi.waitFor(
      () => {
        const index = fakeTelegram.sent.findIndex(({ body }) =>
          body.text?.startsWith("Acme sent an invoice.")
        );
        expect(index).toBeGreaterThan(0);
        return index;
      },
      { timeout: 10_000 }
    );

    expect(createdSummaries()).toEqual(["Pay Acme"]);
    expect(fakeTelegram.sent[triggerIndex]?.body.text).toMatch(/\n\nDone: /u);
    const [undoData] = undoButtonsAt(triggerIndex) ?? [];
    expect(undoData).toMatch(/^undo:u\d+$/u);
    const approvals = await approvalsOf(ownerId);
    expect(approvals.filter(({ state }) => state === "pending")).toEqual([]);

    await pressUndo(9303, String(undoData).slice("undo:".length), triggerIndex);

    expect(deletedEventIds()).toEqual(["new-payacme"]);
  });
});
