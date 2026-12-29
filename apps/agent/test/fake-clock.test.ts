import {
  env,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { schedulesToolName } from "../src/schedule/schedules-tool-names.ts";
import { advanceUntil, advanceWhile, useFakeClock } from "./fake-clock.ts";
import {
  fakeLastingTools,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";
import {
  scheduledTaskRequest,
  seedUntrustedHistory,
} from "./untrusted-history.ts";

const earlierTelegramUserId = 7590;
const pastEvening = Date.parse("2026-01-12T17:00:00.000Z");
const pastNextNoon = Date.parse("2026-01-13T12:00:00.000Z");
const farFutureAlarmAt = Date.parse("2099-01-01T00:00:00.000Z");

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const pendingApprovalsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec("SELECT 1 FROM pending_approvals WHERE state = 'pending'")
      .toArray()
  );

const ownerWithAReminderDueTomorrow = async () => {
  vi.setSystemTime(pastEvening);
  const ownerId = await ownerInWarsaw(earlierTelegramUserId);
  scriptModel([
    {
      callTool: schedulesToolName,
      input: {
        op: "set",
        action: { _tag: "RunPrompt", prompt: "Call Ana about dinner" },
        localDueTime: "2099-11-26T09:00",
        ownerAskedForSchedule: true,
      },
    },
    { say: "This waits for your Approval." },
  ]);
  await seedUntrustedHistory(ownerId);
  await telegramWebhook(
    textUpdate({
      fromUserId: earlierTelegramUserId,
      text: scheduledTaskRequest,
    })
  );
  await advanceUntil(async () =>
    expect(await pendingApprovalsOf(ownerId)).toHaveLength(1)
  );
  return ownerId;
};

const fireRealAlarm = async (ownerId: string) => {
  const agent = await agentOf(ownerId);
  await runInDurableObject(agent, (_, state) =>
    state.storage.setAlarm(farFutureAlarmAt)
  );
  await advanceWhile(runDurableObjectAlarm(agent));
};

useFakeClock();

beforeEach(() => {
  resetFakes();
  fakeLastingTools.add(schedulesToolName);
});

describe("an Owner of an earlier test", () => {
  let earlierOwnerId = "";

  it("leaves a reminder that is due on a past date", async () => {
    earlierOwnerId = await ownerWithAReminderDueTomorrow();
  });

  it("sends nothing when its real alarm fires in a later test", async () => {
    vi.setSystemTime(pastNextNoon);

    await fireRealAlarm(earlierOwnerId);

    expect(fakeTelegram.sent).toEqual([]);
  });
});
