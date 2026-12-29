import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Event, OwnerMessage } from "../src/event.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { fakeApp } from "./fake-app-channel.ts";
import { advanceWhile, useFakeClock } from "./fake-clock.ts";
import {
  fakeLastingTools,
  fakeBurstWait,
  fakeModel,
  fakeTelegram,
  burstInputTexts,
  holdModel,
  ownerTextsOf,
  resetFakes,
} from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const appConversationId = "app-conversation";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const waitFor = (check: () => unknown) =>
  vi.waitFor(check, { timeout: 10_000 });

const waitForInboxDone = (ownerId: string) =>
  waitFor(async () => {
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([]);
  });

let appMessageCount = 0;

const appMessage = (
  text: string,
  extra: Partial<OwnerMessage> = {}
): OwnerMessage => {
  appMessageCount += 1;
  return {
    _tag: "OwnerMessage",
    channel: "app",
    channelUpdateId: `app-update-${appMessageCount}`,
    conversationId: appConversationId,
    channelMessageId: `app-message-${appMessageCount}`,
    text,
    sentAt: new Date().toISOString(),
    ...extra,
  };
};

const receive = async (ownerId: string, event: Event) => {
  const agent = await agentOf(ownerId);
  await agent.receive(event);
};

const sendInApp = (ownerId: string, message: OwnerMessage) =>
  receive(ownerId, message);

const appTexts = () => fakeApp.sent.map((message) => message.text);

const telegramTexts = () =>
  fakeTelegram.sent.map((message) => String(message.body.text));

const restartRecordsOf = async (ownerId: string) => {
  const entries = await rowsOf<{ record: string }>(
    ownerId,
    "SELECT record FROM journal_entries ORDER BY sequence"
  );
  return entries.filter(({ record }) => record.includes('"restart"'));
};

const ownerOnBothChannels = async (telegramUserId: number) => {
  const ownerId = await ownerInWarsaw(telegramUserId);
  await telegramWebhook(textUpdate({ fromUserId: telegramUserId, text: "hi" }));
  await sendInApp(ownerId, appMessage("hello from the app"));
  await waitFor(() => {
    expect(fakeTelegram.sent).toHaveLength(1);
    expect(fakeApp.sent).toHaveLength(1);
  });
  await waitForInboxDone(ownerId);
  return ownerId;
};

const seedScheduledTask = async (ownerId: string, prompt: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Effect.gen(function* seedEffect() {
        const schedules = yield* Schedules;
        yield* schedules.set({
          action: { _tag: "RunPrompt", prompt },
          setBy: "owner",
          dueAt: DateTime.subtract(yield* DateTime.now, { seconds: 5 }),
          sourceEventId: "seed-scheduled-task",
        });
      })
    )
  );

const fireTheAlarm = async (ownerId: string) => {
  const agent = await agentOf(ownerId);
  await advanceWhile(
    runInDurableObject(agent, (instance) => instance.fireDueSchedules())
  );
};

const setPrimaryChannelToApp = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      OwnerPreferences.pipe(
        Effect.flatMap((preferences) =>
          preferences.setPrimaryChannel("app", "setup")
        )
      )
    )
  );

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeLastingTools.add(schedulesToolName);
});

describe("one Owner on two Channels", { timeout: 40_000 }, () => {
  it("does not restart a running Turn for a message from the other Channel and answers it in its own Turn and Channel", async () => {
    const ownerId = await ownerInWarsaw(581_004);
    fakeBurstWait.maxWaitMillis = 60_000;
    const releaseModel = holdModel();
    await telegramWebhook(
      textUpdate({ fromUserId: 581_004, text: "first in Telegram" })
    );
    await waitFor(() => expect(fakeModel.doGenerateCalls).toHaveLength(1));

    await sendInApp(ownerId, appMessage("meanwhile in the app"));
    releaseModel();
    await advanceWhile(
      waitFor(() => {
        expect(fakeTelegram.sent).toHaveLength(1);
        expect(fakeApp.sent).toHaveLength(1);
      })
    );
    await waitForInboxDone(ownerId);

    expect(await restartRecordsOf(ownerId)).toEqual([]);
    expect(telegramTexts()).toEqual(["You said: first in Telegram"]);
    expect(appTexts()).toEqual(["You said: meanwhile in the app"]);
    expect(fakeModel.doGenerateCalls).toHaveLength(2);
  });
});

describe(
  "Owner messages from two Channels in one Quiet Gap",
  { timeout: 40_000 },
  () => {
    it("make one Burst for each Channel, and each Turn answers in its own Channel", async () => {
      const ownerId = await ownerInWarsaw(581_006);
      fakeBurstWait.quietMillis = 1000;
      fakeBurstWait.maxWaitMillis = 60_000;

      await telegramWebhook(
        textUpdate({ fromUserId: 581_006, text: "one in Telegram" })
      );
      await sendInApp(ownerId, appMessage("one in the app"));
      await telegramWebhook(
        textUpdate({
          fromUserId: 581_006,
          text: "two in Telegram",
          messageId: 2,
        })
      );
      await advanceWhile(
        waitFor(() => {
          expect(fakeTelegram.sent).toHaveLength(1);
          expect(fakeApp.sent).toHaveLength(1);
        })
      );
      await waitForInboxDone(ownerId);

      const [telegramTurn, appTurn] = fakeModel.doGenerateCalls;
      expect(fakeModel.doGenerateCalls).toHaveLength(2);
      expect(ownerTextsOf(telegramTurn?.prompt ?? [])).toEqual(
        burstInputTexts("one in Telegram", "two in Telegram")
      );
      expect(ownerTextsOf(appTurn?.prompt ?? []).at(-1)).toBe("one in the app");
      expect(telegramTexts()).toHaveLength(1);
      expect(appTexts()).toHaveLength(1);
    });
  }
);

describe("a Side Session run", { timeout: 40_000 }, () => {
  it("sends to the Primary Channel: Telegram by default, and the app when the Owner Preference names it", async () => {
    const ownerId = await ownerOnBothChannels(581_005);

    await seedScheduledTask(ownerId, "Check the plants");
    await fireTheAlarm(ownerId);
    await fireTheAlarm(ownerId);
    await waitFor(() => expect(fakeTelegram.sent).toHaveLength(2));
    expect(telegramTexts().at(-1)).toBe("You said: Check the plants");
    expect(fakeApp.sent).toHaveLength(1);

    await setPrimaryChannelToApp(ownerId);
    await seedScheduledTask(ownerId, "Water the plants");
    await fireTheAlarm(ownerId);
    await fireTheAlarm(ownerId);
    await waitFor(() => expect(fakeApp.sent).toHaveLength(2));
    expect(appTexts().at(-1)).toBe("You said: Water the plants");
    expect(fakeApp.sent[1]?.conversationId).toBe(appConversationId);
    expect(fakeTelegram.sent).toHaveLength(2);
    await waitForInboxDone(ownerId);
  });
});
