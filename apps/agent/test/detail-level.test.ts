import { env, runInDurableObject } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { detailLevelMeanings } from "../src/preferences/detail-level.ts";
import type { DetailLevel } from "../src/preferences/detail-level.ts";
import { changesToolName } from "../src/receipt/changes-tool-names.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { advanceUntil, useFakeClock } from "./fake-clock.ts";
import {
  fakeModel,
  ownerContextBlockOf,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { toolOutputOf } from "./mcp-approval-flow.ts";
import { ownerInWarsaw } from "./owner-with-data.ts";
import { telegramWebhook, textUpdate } from "./telegram-requests.ts";

const dayMillis = 24 * 60 * 60 * 1000;

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (_, state) => state.storage.sql.exec<Row>(query).toArray()
  );

const say = async (userId: number, ownerId: string, text: string) => {
  await telegramWebhook(textUpdate({ fromUserId: userId, text }));
  await advanceUntil(async () =>
    expect(
      await rowsOf(
        ownerId,
        "SELECT event_id FROM inbox_events WHERE state = 'pending'"
      )
    ).toEqual([])
  );
};

const setLevel = (detailLevel: DetailLevel) => ({
  callTool: settingsToolName,
  input: { op: "detail_level", detailLevel },
});

const levelLine = (level: DetailLevel) =>
  `The Detail Level of the Owner: ${level}. ${detailLevelMeanings[level]}`;

const lastOwnerContext = () =>
  ownerContextBlockOf(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

useFakeClock();

beforeEach(() => {
  resetFakes();
});

describe("the Detail Level", () => {
  it("is normal at first, changes in words, holds on a new day, and is undone in words", async () => {
    const userId = 8760;
    const ownerId = await ownerInWarsaw(userId);
    scriptModel([setLevel("brief"), { say: "ok" }]);

    await say(userId, ownerId, "your messages are too long");

    expect(lastOwnerContext()).toContain(levelLine("normal"));
    expect(toolOutputOf(settingsToolName)).toContain(detailLevelMeanings.brief);
    expect(
      await rowsOf(ownerId, "SELECT entry_id FROM profile_entries")
    ).toEqual([]);

    vi.setSystemTime(Date.now() + dayMillis);
    scriptModel([
      { callTool: changesToolName, input: { op: "undo", itemId: "u1" } },
      { say: "back to normal" },
    ]);
    await say(userId, ownerId, "undo that");

    expect(lastOwnerContext()).toContain(levelLine("brief"));

    scriptModel([{ say: "hi" }]);
    await say(userId, ownerId, "hi");

    expect(lastOwnerContext()).toContain(levelLine("normal"));
  });

  it("changes nothing when the level is already set", async () => {
    const userId = 8761;
    const ownerId = await ownerInWarsaw(userId);
    scriptModel([setLevel("normal"), { say: "ok" }]);

    await say(userId, ownerId, "normal length please");

    expect(toolOutputOf(settingsToolName)).toContain('"changed":false');
    expect(
      await rowsOf(
        ownerId,
        "SELECT value FROM owner_preferences WHERE key = 'detail_level'"
      )
    ).toEqual([]);
  });
});
