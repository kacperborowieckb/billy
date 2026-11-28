import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { Journal } from "../src/journal/journal.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { Inbox } from "../src/personal-agent/inbox.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { staySilentToolName } from "../src/personal-agent/stay-silent-tool.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { setTimeZoneToolName } from "../src/preferences/set-time-zone-tool.ts";
import { briefPrompt } from "../src/schedule/brief-prompt.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import {
  failModel,
  fakeReplyPrefix,
  fakeTelegram,
  holdModel,
  resetFakes,
  scriptModel,
  testTypingRepeatMillis,
} from "./fakes.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<A, E, Inbox | Journal | OwnerPreferences | Schedules>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const journalTagsOf = (ownerId: string) =>
  inAgent(
    ownerId,
    Journal.pipe(
      Effect.flatMap((journal) => journal.read),
      Effect.map((entries) => entries.map((entry) => entry.record._tag))
    )
  );

const turnIsDone = (ownerId: string) =>
  vi.waitFor(
    async () =>
      expect(
        await inAgent(
          ownerId,
          Inbox.pipe(Effect.flatMap((inbox) => inbox.pending))
        )
      ).toEqual([]),
    { timeout: 10_000 }
  );

const endTurnAfterTest = (
  ownerId: string,
  ...releases: readonly (() => void)[]
) => {
  onTestFinished(async () => {
    for (const release of releases) {
      release();
    }
    await turnIsDone(ownerId);
  });
};

const giveStrayTypingTimeToArrive = () =>
  scheduler.wait(testTypingRepeatMillis * 5);

const warsawName = "Europe/Warsaw";
const warsaw = DateTime.zoneMakeNamedUnsafe(warsawName);

const localClock = (instant: DateTime.Utc) => {
  const { hour, minute } = DateTime.toParts(DateTime.setZone(instant, warsaw));
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
};

beforeEach(() => {
  resetFakes();
});

describe("Acknowledge: typing while the agent works", () => {
  it("shows typing before the model call of the Owner message", async () => {
    const ownerId = await addOwner(12_101);
    const releaseModel = holdModel();
    endTurnAfterTest(ownerId, releaseModel);

    await telegramWebhook(
      textUpdate({ fromUserId: 12_101, text: "hello", messageId: 41 })
    );

    await vi.waitFor(() =>
      expect(fakeTelegram.chatActionsAtModelCalls).toHaveLength(1)
    );
    expect(fakeTelegram.chatActionsAtModelCalls[0]).toBeGreaterThanOrEqual(1);
    await vi.waitFor(() =>
      expect(fakeTelegram.chatActions[0]).toMatchObject({
        chatId: 12_101,
        action: "typing",
      })
    );
    releaseModel();
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1));
  });

  it("repeats typing while the model is held and stops after the reply is delivered", async () => {
    const ownerId = await addOwner(12_102);
    const releaseModel = holdModel();
    endTurnAfterTest(ownerId, releaseModel);

    await telegramWebhook(textUpdate({ fromUserId: 12_102, text: "slow one" }));
    await vi.waitFor(() =>
      expect(fakeTelegram.chatActions.length).toBeGreaterThanOrEqual(2)
    );
    expect(fakeTelegram.sent).toEqual([]);

    releaseModel();
    await turnIsDone(ownerId);
    await giveStrayTypingTimeToArrive();

    expect(await journalTagsOf(ownerId)).toContain("ReplySent");
    expect(fakeTelegram.chatActions).toHaveLength(
      fakeTelegram.chatActionsAtSends[0] ?? -1
    );
    expect(
      new Set(
        fakeTelegram.chatActions.map(
          (action) => `${action.chatId}:${action.action}`
        )
      )
    ).toEqual(new Set(["12102:typing"]));
    expect(fakeTelegram.sent).toHaveLength(1);
  });

  it("repeats typing while the model decides and stops after the Turn stays silent", async () => {
    const ownerId = await addOwner(12_109);
    scriptModel([{ callTool: staySilentToolName, input: {} }]);
    const releaseModel = holdModel();
    endTurnAfterTest(ownerId, releaseModel);

    await telegramWebhook(textUpdate({ fromUserId: 12_109, text: "ok" }));
    await vi.waitFor(() =>
      expect(fakeTelegram.chatActions.length).toBeGreaterThanOrEqual(2)
    );

    releaseModel();
    await turnIsDone(ownerId);
    const afterSilence = fakeTelegram.chatActions.length;
    await giveStrayTypingTimeToArrive();

    expect(await journalTagsOf(ownerId)).toContain("StayedSilent");
    expect(fakeTelegram.chatActions).toHaveLength(afterSilence);
    expect(fakeTelegram.sent).toEqual([]);
  });

  it("sends no typing after the reply starts to send, also while Telegram is slow to confirm", async () => {
    const ownerId = await addOwner(12_106);
    const releaseModel = holdModel();
    const confirmSend = fakeTelegram.holdSends();
    endTurnAfterTest(ownerId, releaseModel, confirmSend);

    await telegramWebhook(textUpdate({ fromUserId: 12_106, text: "stop me" }));
    await vi.waitFor(() =>
      expect(fakeTelegram.chatActions.length).toBeGreaterThanOrEqual(2)
    );
    releaseModel();
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1));
    await giveStrayTypingTimeToArrive();

    expect(fakeTelegram.chatActionsAtSends).toHaveLength(1);
    expect(fakeTelegram.chatActions).toHaveLength(
      fakeTelegram.chatActionsAtSends[0] ?? -1
    );
    confirmSend();
    await vi.waitFor(async () =>
      expect(await journalTagsOf(ownerId)).toContain("ReplySent")
    );
  });

  it("covers the honest failure notice and sends no typing after it", async () => {
    const ownerId = await addOwner(12_107);
    const releaseModel = holdModel();
    failModel(3);
    endTurnAfterTest(ownerId, releaseModel);

    await telegramWebhook(textUpdate({ fromUserId: 12_107, text: "fail me" }));
    await vi.waitFor(() =>
      expect(fakeTelegram.chatActions.length).toBeGreaterThanOrEqual(2)
    );
    releaseModel();
    await turnIsDone(ownerId);
    await giveStrayTypingTimeToArrive();

    expect(await journalTagsOf(ownerId)).toContain("TurnFailed");
    expect(fakeTelegram.chatActionsAtSends).toHaveLength(1);
    expect(fakeTelegram.chatActions).toHaveLength(
      fakeTelegram.chatActionsAtSends[0] ?? -1
    );
  }, 20_000);

  it("keeps repeating when one typing signal gets no answer", async () => {
    const ownerId = await addOwner(12_108);
    fakeTelegram.answerChatActionsWith("hang-first");
    const releaseModel = holdModel();
    endTurnAfterTest(ownerId, releaseModel);

    await telegramWebhook(
      textUpdate({ fromUserId: 12_108, text: "unanswered" })
    );
    await vi.waitFor(() =>
      expect(fakeTelegram.chatActions.length).toBeGreaterThanOrEqual(2)
    );
    releaseModel();
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1));
  });

  it("keeps the Turn's outcome when Telegram refuses the typing signal", async () => {
    const ownerId = await addOwner(12_103);
    fakeTelegram.answerChatActionsWith("refuse");

    await telegramWebhook(textUpdate({ fromUserId: 12_103, text: "refused" }));
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1));

    expect(fakeTelegram.chatActions.length).toBeGreaterThanOrEqual(1);
    expect(fakeTelegram.sent[0]?.body.text).toBe(`${fakeReplyPrefix}refused`);
    await vi.waitFor(async () =>
      expect(await journalTagsOf(ownerId)).toEqual([
        "EventReceived",
        "ReplyPlanned",
        "SendStarted",
        "ReplySent",
      ])
    );
  });

  it("delivers the reply when Telegram never answers a typing signal", async () => {
    const ownerId = await addOwner(12_104);
    fakeTelegram.answerChatActionsWith("hang");

    await telegramWebhook(textUpdate({ fromUserId: 12_104, text: "hanging" }));
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1));

    expect(fakeTelegram.chatActions.length).toBeGreaterThanOrEqual(1);
    expect(fakeTelegram.sent[0]?.body.text).toBe(`${fakeReplyPrefix}hanging`);
    await vi.waitFor(async () =>
      expect(await journalTagsOf(ownerId)).toContain("ReplySent")
    );
  });

  it("shows no typing for a fired Reminder, Scheduled Task, or Proactive Message", async () => {
    const ownerId = await addOwner(12_105);
    scriptModel([
      { callTool: setTimeZoneToolName, input: { timeZone: warsawName } },
      { say: "Done" },
    ]);
    await telegramWebhook(
      textUpdate({ fromUserId: 12_105, text: "I live in Warsaw" })
    );
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1));
    await turnIsDone(ownerId);
    const now = DateTime.nowUnsafe();
    await inAgent(
      ownerId,
      Effect.gen(function* seedDueSchedules() {
        const preferences = yield* OwnerPreferences;
        yield* preferences.setQuietHours(
          {
            start: localClock(DateTime.add(now, { hours: 2 })),
            end: localClock(DateTime.add(now, { hours: 3 })),
          },
          { start: "22:00", end: "08:00" },
          "test-setup"
        );
        const schedules = yield* Schedules;
        const dueAt = DateTime.subtract(now, { seconds: 5 });
        yield* schedules.set({
          action: { _tag: "SendText", text: "Water the plants" },
          setBy: "owner",
          dueAt,
          sourceEventId: "setup-reminder",
        });
        yield* schedules.set({
          action: { _tag: "RunPrompt", prompt: "List my notes" },
          setBy: "owner",
          dueAt,
          sourceEventId: "setup-task",
        });
      })
    );
    const beforeFires = fakeTelegram.chatActions.length;

    await runInDurableObject(await agentOf(ownerId), (instance, state) => {
      state.storage.sql.exec(
        "UPDATE schedules SET next_due_at = ? WHERE set_by = 'agent' AND text = ?",
        DateTime.formatIso(DateTime.subtract(now, { seconds: 5 })),
        briefPrompt
      );
      return instance.fireDueSchedules();
    });
    await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(4));
    await giveStrayTypingTimeToArrive();

    expect(fakeTelegram.sent.map((sent) => sent.body.text)).toContain(
      "Water the plants"
    );
    expect(fakeTelegram.chatActions).toHaveLength(beforeFires);
  });
});
