import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { storeAsBeforeOneSettingsTool } from "./earlier-setting-records.ts";
import {
  fakeLastingTools,
  fakeModel,
  fakeTelegram,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import {
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const setQuietHours = {
  callTool: settingsToolName,
  input: { op: "quiet_hours", start: "22:30", end: "08:15" },
};

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const quietHoursOf = (ownerId: string) =>
  rowsOf<{ value: string }>(
    ownerId,
    "SELECT value FROM owner_preferences WHERE key = 'quiet_hours'"
  );

const say = async (userId: number, ownerId: string, text: string) => {
  const sentBefore = fakeTelegram.sent.length;
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await vi.waitFor(
    async () => {
      expect(fakeTelegram.sent.length).toBeGreaterThan(sentBefore);
      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM inbox_events WHERE state = 'pending'"
        )
      ).toEqual([]);
    },
    { timeout: 10_000 }
  );
};

const lastPrompt = () =>
  JSON.stringify(fakeModel.doGenerateCalls.at(-1)?.prompt);

beforeEach(() => {
  resetFakes();
});

describe("Records from before the settings tool", { timeout: 30_000 }, () => {
  it("show an open card and run it after the tap", async () => {
    const userId = 98_501;
    fakeLastingTools.add(settingsToolName);
    const ownerId = await ownerInWarsaw(userId);
    scriptModel([setQuietHours, { say: "It waits for your tap." }]);
    await say(userId, ownerId, "quiet from 22:30 to 8:15");
    expect(
      await storeAsBeforeOneSettingsTool(ownerId, {
        table: "pending_approvals",
        column: "frozen_input",
        op: "quiet_hours",
        earlierName: "quiet_hours",
      })
    ).toBe('{"start":"22:30","end":"08:15"}');
    await rowsOf(
      ownerId,
      "UPDATE pending_approvals SET tool_name = 'quiet_hours'"
    );
    const [card] = await rowsOf<{
      pending_approval_id: string;
      channel_message_id: string;
    }>(ownerId, "SELECT * FROM pending_approvals WHERE state = 'pending'");

    scriptModel([{ say: "One card." }]);
    await say(userId, ownerId, "what waits for me?");

    expect(lastPrompt()).toContain(
      `${card?.pending_approval_id} (settings (op quiet_hours)): Set the Quiet Hours from 22:30 to 08:15`
    );
    expect(await quietHoursOf(ownerId)).toEqual([]);

    scriptModel([{ say: "Set." }]);
    await telegramWebhook(
      pressUpdate({
        fromUserId: userId,
        data: `approve:${card?.pending_approval_id}`,
        messageId: Number(card?.channel_message_id),
      })
    );

    await vi.waitFor(
      async () =>
        expect(await quietHoursOf(ownerId)).toEqual([
          { value: '{"start":"22:30","end":"08:15"}' },
        ]),
      { timeout: 10_000 }
    );
  });
});
