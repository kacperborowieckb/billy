import { env, runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ApprovalAnswered, Event, OwnerMessage } from "../src/event.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import { fakeApp } from "./fake-app-channel.ts";
import { advanceWhile, useFakeClock } from "./fake-clock.ts";
import {
  fakeBurstWait,
  fakeModel,
  fakeTelegram,
  burstInputTexts,
  holdModel,
  ownerTextsOf,
  resetFakes,
  scriptModel,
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

const pressIn = (
  channel: ApprovalAnswered["channel"],
  ownerId: string,
  press: Omit<ApprovalAnswered, "_tag" | "channel">
) => receive(ownerId, { _tag: "ApprovalAnswered", channel, ...press });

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

const forwardedInvitation =
  "Dinner at Osteria on Friday 27 Nov at 19:00. Call Ana before Thursday.";

const scheduledTaskInput = {
  action: { _tag: "RunPrompt", prompt: "Call Ana about dinner" },
  localDueTime: "2099-11-26T09:00",
  ownerAskedForSchedule: true,
};

interface ApprovalRow extends Record<string, SqlStorageValue> {
  pending_approval_id: string;
  state: string;
  channel: string | null;
  channel_message_id: string | null;
}

const approvalsOf = (ownerId: string) =>
  rowsOf<ApprovalRow>(
    ownerId,
    "SELECT pending_approval_id, state, channel, channel_message_id FROM pending_approvals ORDER BY position"
  );

const approvalStateOf = async (ownerId: string) => {
  const [approval] = await approvalsOf(ownerId);
  return approval?.state;
};

const askForApprovalInApp = async (ownerId: string) => {
  scriptModel([
    { callTool: setScheduleToolName, input: scheduledTaskInput },
    { say: "This Reminder waits for your Approval." },
  ]);
  await sendInApp(
    ownerId,
    appMessage(forwardedInvitation, { forwardOrigin: "Ana Kowal" })
  );
  await waitFor(async () => {
    const [approval] = await approvalsOf(ownerId);
    expect(approval?.state).toBe("pending");
  });
  const [approval] = await approvalsOf(ownerId);
  return {
    id: approval?.pending_approval_id ?? "",
    messageId: approval?.channel_message_id ?? "",
  };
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
});

describe("one Owner on two Channels", { timeout: 40_000 }, () => {
  it("answers each Owner message Turn in the Channel of its Event", async () => {
    await ownerOnBothChannels(581_001);

    expect(telegramTexts()).toEqual(["You said: hi"]);
    expect(appTexts()).toEqual(["You said: hello from the app"]);
    expect(fakeApp.sent[0]?.conversationId).toBe(appConversationId);
  });

  it("sends the reply Turn after an Approval in the Channel of its Event and runs the call once", async () => {
    const ownerId = await ownerOnBothChannels(581_002);
    const { id, messageId } = await askForApprovalInApp(ownerId);
    const [approval] = await approvalsOf(ownerId);
    expect(approval?.channel).toBe("app");
    const telegramSends = fakeTelegram.sent.length;
    scriptModel([{ say: "Your Reminder is set." }]);

    await pressIn("app", ownerId, {
      pressId: "app-press-1",
      conversationId: appConversationId,
      channelMessageId: messageId,
      pendingApprovalId: id,
      answer: "approve",
    });
    await waitForInboxDone(ownerId);

    expect(await approvalStateOf(ownerId)).toBe("executed");
    expect(appTexts().at(-1)).toBe("Your Reminder is set.");
    expect(fakeApp.edits).toHaveLength(1);
    expect(fakeApp.pressAnswers).toEqual([{ pressId: "app-press-1" }]);
    expect(fakeTelegram.sent).toHaveLength(telegramSends);
    expect(fakeTelegram.edits).toEqual([]);
  });

  it("runs nothing for an Approval press from a Channel that did not show the Approval", async () => {
    const ownerId = await ownerOnBothChannels(581_003);
    const { id, messageId } = await askForApprovalInApp(ownerId);
    const modelCalls = fakeModel.doGenerateCalls.length;

    await pressIn("telegram", ownerId, {
      pressId: "telegram-press-1",
      conversationId: "581003",
      channelMessageId: messageId,
      pendingApprovalId: id,
      answer: "approve",
    });
    await waitForInboxDone(ownerId);

    expect(await approvalStateOf(ownerId)).toBe("pending");
    expect(await rowsOf(ownerId, "SELECT schedule_id FROM schedules")).toEqual(
      []
    );
    expect(fakeModel.doGenerateCalls).toHaveLength(modelCalls);
    expect(fakeApp.edits).toEqual([]);
    expect(fakeTelegram.edits).toEqual([]);
  });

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

describe("typing for a waiting Owner message", { timeout: 40_000 }, () => {
  it("shows in the app while a due Telegram Burst runs its Turn", async () => {
    const ownerId = await ownerInWarsaw(581_007);
    fakeBurstWait.quietMillis = 1000;
    fakeBurstWait.maxWaitMillis = 60_000;
    const releaseModel = holdModel();
    await telegramWebhook(
      textUpdate({ fromUserId: 581_007, text: "first in Telegram" })
    );
    await advanceWhile(
      waitFor(() => expect(fakeModel.doGenerateCalls).toHaveLength(1))
    );

    await sendInApp(ownerId, appMessage("meanwhile in the app"));
    await waitFor(() => expect(fakeApp.typing).toEqual([appConversationId]));
    releaseModel();
    await advanceWhile(
      waitFor(() => {
        expect(fakeTelegram.sent).toHaveLength(1);
        expect(fakeApp.sent).toHaveLength(1);
      })
    );
    await waitForInboxDone(ownerId);
  });
});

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
