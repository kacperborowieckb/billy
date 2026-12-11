import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { fakeModel, fakeTelegram, resetFakes } from "./fakes.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { seedDueScheduledTask } from "./scheduled-task-seed.ts";

const earlierTelegramUserId = 7591;

const alarmOf = async (ownerId: string) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (_, state) => state.storage.getAlarm()
  );

beforeEach(() => {
  resetFakes();
});

describe("an Owner of an earlier test under the real clock", () => {
  let earlierOwnerId = "";

  it("exists when the next test starts", async () => {
    earlierOwnerId = await ownerInWarsaw(earlierTelegramUserId);
  });

  it("sends nothing when its due work fires a real alarm in a later test", async () => {
    await seedDueScheduledTask(earlierOwnerId, "Call Ana about dinner");

    await vi.waitFor(async () =>
      expect({
        alarmRan: (await alarmOf(earlierOwnerId)) === null,
        modelCalls: fakeModel.doGenerateCalls.length,
      }).not.toEqual({ alarmRan: false, modelCalls: 0 })
    );

    expect(fakeModel.doGenerateCalls).toHaveLength(0);
    expect(fakeTelegram.sent).toEqual([]);
  });
});
