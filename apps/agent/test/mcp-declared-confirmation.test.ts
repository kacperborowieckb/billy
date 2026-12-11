import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { textResult } from "../control/fake-mcp-options.ts";
import type { FakeMcpCallParams } from "../control/fake-mcp-server.ts";
import { calendarCatalogEntry } from "../control/mcp-flow/calendar-profile-entry.ts";
import { fakeCalendarTools } from "../control/mcp-flow/fake-calendar-tools.ts";
import {
  answerCalendarTool,
  fakeCalendarDeleteQuestion,
} from "../control/mcp-flow/fake-calendar.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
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
  askForCall,
  mcpCallOf,
  pressApprove,
  say,
} from "./mcp-approval-flow.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { quietHoursAndBriefLaterToday } from "./quiet-hours-setup.ts";
import { pressUpdate, telegramWebhook } from "./telegram-requests.ts";
import { multiTurnTimeout } from "./trigger-flow.ts";

const allowOnce = {
  approval_choice: {
    action: "accept",
    content: { approval_choice: "ALLOW_ONCE" },
  },
};

const deleteCallParams = () =>
  fakeMcpServer.callParams.filter(({ name }) => name === "delete_event");

const sentAnswers = () =>
  deleteCallParams().map(({ inputResponses }) => inputResponses);

const answerDeleteWith =
  (answer: (params: FakeMcpCallParams) => object) =>
  (name: string, args: Record<string, unknown>, params: FakeMcpCallParams) =>
    name === "delete_event"
      ? answer(params)
      : answerCalendarTool(name, args, params);

const booleanConfirmQuestion = {
  ...fakeCalendarDeleteQuestion,
  inputRequests: {
    confirm: {
      method: "elicitation/create",
      params: {
        mode: "form",
        message: "Delete this event?",
        requestedSchema: {
          type: "object",
          properties: { confirm: { type: "boolean" } },
        },
      },
    },
  },
};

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

const addedByScheduledTask = async (ownerId: string) => {
  scriptModel([
    mcpCallOf(calendarCatalogEntry.catalogId, "create_event", {
      summary: "Yoga",
      startTime: "2031-03-04T18:00:00",
      endTime: "2031-03-04T19:00:00",
    }),
    { say: "I added yoga." },
  ]);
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

const deleteJournal = async (ownerId: string) => {
  const rows = await runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<{ record: string }>(
        "SELECT record FROM journal_entries WHERE kind = 'McpToolCalled' ORDER BY sequence"
      )
      .toArray()
  );
  return rows
    .map((row) => JSON.parse(row.record) as Record<string, unknown>)
    .filter((record) => record["tool"] === "delete_event")
    .map((record) => record["status"]);
};

const undoneRows = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<{ undone: number }>(
        "SELECT undone_at IS NOT NULL AS undone FROM receipt_undos"
      )
      .toArray()
  );

const serverQuestionStatesOf = async (ownerId: string) => {
  const rows = await approvalsOf(ownerId);
  return rows
    .filter((row) => row["kind"] === "server_question")
    .map((row) => row.state);
};

const undoAddedEvent = async (telegramUserId: number) => {
  const ownerId = await ownerWithCalendar(telegramUserId);
  const sentIndex = await addedByScheduledTask(ownerId);
  await telegramWebhook(
    pressUpdate({
      fromUserId: telegramUserId,
      data: "undo:u1",
      messageId: fakeTelegramMessageIdAt(sentIndex),
    })
  );
  await vi.waitFor(
    async () => expect(await deleteJournal(ownerId)).toHaveLength(1),
    { timeout: 10_000 }
  );
  return ownerId;
};

beforeEach(() => {
  resetFakes();
  fakeMcpServer.useTools(fakeCalendarTools);
  fakeMcpServer.answerWith(answerCalendarTool);
  fakeMcpServer.speakModernEra(true);
});

describe("the Undo of a calendar event", multiTurnTimeout, () => {
  it("answers the declared confirm question of delete_event once, deletes the event, and marks the item undone", async () => {
    const ownerId = await undoAddedEvent(9311);

    expect(sentAnswers()).toEqual([undefined, allowOnce]);
    expect(deleteCallParams().at(-1)?.requestState).toBe(
      fakeCalendarDeleteQuestion.requestState
    );
    expect(deleteCallParams().map(({ arguments: args }) => args)).toEqual([
      { eventId: "new-yoga" },
      { eventId: "new-yoga" },
    ]);
    expect(await deleteJournal(ownerId)).toEqual(["done"]);
    expect(await undoneRows(ownerId)).toEqual([{ undone: 1 }]);
    expect(await serverQuestionStatesOf(ownerId)).toEqual([]);
  });

  it("sends no answer to a question of another shape, and the item stays", async () => {
    fakeMcpServer.answerWith(answerDeleteWith(() => booleanConfirmQuestion));

    const ownerId = await undoAddedEvent(9312);

    expect(sentAnswers()).toEqual([undefined]);
    expect(await deleteJournal(ownerId)).toEqual(["failed"]);
    expect(await undoneRows(ownerId)).toEqual([{ undone: 0 }]);
  });

  it("answers only once when the server asks again, and the item stays", async () => {
    fakeMcpServer.answerWith(
      answerDeleteWith(() => fakeCalendarDeleteQuestion)
    );

    const ownerId = await undoAddedEvent(9313);

    expect(sentAnswers()).toEqual([undefined, allowOnce]);
    expect(await deleteJournal(ownerId)).toEqual(["failed"]);
    expect(await undoneRows(ownerId)).toEqual([{ undone: 0 }]);
  });

  it("keeps the item when the service denies the delete", async () => {
    fakeMcpServer.answerWith(
      answerDeleteWith(({ inputResponses }) =>
        inputResponses === undefined
          ? fakeCalendarDeleteQuestion
          : textResult("Action canceled.", true)
      )
    );

    const ownerId = await undoAddedEvent(9314);

    expect(sentAnswers()).toEqual([undefined, allowOnce]);
    expect(await deleteJournal(ownerId)).toEqual(["failed"]);
    expect(await undoneRows(ownerId)).toEqual([{ undone: 0 }]);
  });
});

describe("an approved delete_event call", multiTurnTimeout, () => {
  it("answers the declared confirm question with the Approve tap, with no Server Question card", async () => {
    const { ownerId, approval } = await askForCall(
      9315,
      mcpCallOf(calendarCatalogEntry.catalogId, "delete_event", {
        eventId: "evt-dentist",
      })
    );
    scriptModel([{ say: "Deleted." }]);

    await pressApprove(9315, approval);

    await vi.waitFor(
      async () => expect(await deleteJournal(ownerId)).toEqual(["done"]),
      { timeout: 10_000 }
    );
    expect(sentAnswers()).toEqual([undefined, allowOnce]);
    expect(await serverQuestionStatesOf(ownerId)).toEqual([]);
  });

  it("still makes a Server Question card for a question of another shape", async () => {
    fakeMcpServer.answerWith(answerDeleteWith(() => booleanConfirmQuestion));
    const { ownerId, approval } = await askForCall(
      9316,
      mcpCallOf(calendarCatalogEntry.catalogId, "delete_event", {
        eventId: "evt-dentist",
      })
    );

    await pressApprove(9316, approval);

    await vi.waitFor(
      async () =>
        expect(await serverQuestionStatesOf(ownerId)).toEqual(["pending"]),
      { timeout: 10_000 }
    );
    expect(sentAnswers()).toEqual([undefined]);
  });
});
