import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { setScheduleToolName } from "../src/schedule/set-schedule-tool.ts";
import {
  fakeLastingTools,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { ownerInWarsaw, seedScheduledTasks } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";
import {
  scheduledTaskRequest,
  seedUntrustedHistory,
} from "./untrusted-history.ts";

const askInOwnWords = async (userId: number, ownerId: string) => {
  await seedUntrustedHistory(ownerId);
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text: scheduledTaskRequest })
  );
};

const pendingApprovalCount = async (ownerId: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (_, state) =>
      state.storage.sql
        .exec<{ count: number }>(
          "SELECT count(*) AS count FROM pending_approvals"
        )
        .one().count
  );

const toolResultsSentToModel = () =>
  JSON.stringify(
    fakeModel.doGenerateCalls.flatMap((call) =>
      call.prompt.filter((message) => message.role === "tool")
    )
  );

const refusedWith = async (
  { userId, ownerId }: { readonly userId: number; readonly ownerId: string },
  call: { readonly tool: string; readonly input: Record<string, unknown> },
  reason: string
) => {
  scriptModel([
    { callTool: call.tool, input: call.input },
    { say: "I could not do that." },
  ]);

  await askInOwnWords(userId, ownerId);
  await vi.waitFor(() => expect(fakeTelegram.sent).toHaveLength(1), {
    timeout: 10_000,
  });

  expect(await pendingApprovalCount(ownerId)).toBe(0);
  expect(fakeTelegram.sent[0]?.body.reply_markup).toBeUndefined();
  expect(toolResultsSentToModel()).toContain(reason);
};

beforeEach(() => {
  resetFakes();
  fakeLastingTools.add("set_schedule").add("change_schedule");
});

describe("A call that its tool would refuse", () => {
  it("gets no Pending Approval for a Scheduled Task when the limit of active Scheduled Tasks is reached", async () => {
    const ownerId = await ownerInWarsaw(9311);
    await seedScheduledTasks(
      ownerId,
      defaultBehaviorConfig.maxActiveScheduledTasks
    );

    await refusedWith(
      { userId: 9311, ownerId },
      {
        tool: setScheduleToolName,
        input: {
          action: { _tag: "RunPrompt", prompt: "List my notes" },
          localDueTime: "2099-11-26T09:00",
          ownerAskedForSchedule: true,
        },
      },
      `${defaultBehaviorConfig.maxActiveScheduledTasks} active Scheduled Tasks`
    );
  });
});
