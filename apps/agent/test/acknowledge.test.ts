import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { Journal } from "../src/journal/journal.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import type { OwnerPreferences } from "../src/preferences/owner-preferences.ts";
import type { Schedules } from "../src/schedule/schedules.ts";
import { passTime, useFakeClock } from "./fake-clock.ts";
import {
  fakeTelegram,
  holdModel,
  resetFakes,
  testTypingRepeatMillis,
} from "./fakes.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const inAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<A, E, Journal | OwnerPreferences | Schedules>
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

const queuedTurnsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), async (instance) => {
    const schedules = await instance.listSchedules();
    return schedules.filter((schedule) => schedule.callback === "runTurn");
  });

const turnIsDone = (ownerId: string) =>
  vi.waitFor(async () => expect(await queuedTurnsOf(ownerId)).toEqual([]), {
    timeout: 10_000,
  });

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

const giveStrayTypingTimeToArrive = () => passTime(testTypingRepeatMillis * 5);

useFakeClock();

beforeEach(() => {
  resetFakes();
});

describe("Acknowledge: typing while the agent works", () => {
  it("shows typing while the model is held and none after the reply is delivered", async () => {
    const ownerId = await addOwner(12_102);
    const releaseModel = holdModel();
    endTurnAfterTest(ownerId, releaseModel);

    await telegramWebhook(textUpdate({ fromUserId: 12_102, text: "slow one" }));
    await vi.waitFor(() =>
      expect(fakeTelegram.chatActions.length).toBeGreaterThanOrEqual(1)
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
});
