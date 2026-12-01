import { runInDurableObject } from "cloudflare:test";
import { sql } from "drizzle-orm";
import { DateTime, Effect, Layer, Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeProposalToolName } from "../src/approval/proposal-tool-names.ts";
import { ReviewRequestSchema } from "../src/auto-review/review-request.ts";
import { AgentStorage } from "../src/personal-agent/agent-storage.ts";
import { identityNotPickedLine } from "../src/personal-agent/context-labels.ts";
import personalAgentMigrations from "../src/personal-agent/migrations/migrations.js";
import { identityPresetTexts } from "../src/preferences/identity-preset.ts";
import type { IdentityPreset } from "../src/preferences/identity-preset.ts";
import { setIdentityPresetToolName } from "../src/preferences/set-identity-preset-tool.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import {
  fakeModel,
  fakeReviewerModel,
  fakeTelegram,
  ownerContextBlockOf,
  resetFakes,
  scriptModel,
  scriptReviewer,
} from "./fakes.ts";
import {
  agentOf,
  proposalsOf,
  toolOutputOf,
  waitForSentAfter,
} from "./mcp-approval-flow.ts";
import type { ProposalRow } from "./mcp-approval-flow.ts";
import { choice, offerOf } from "./proposal-offers.ts";
import {
  addOwner,
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const identityMigration = "20261201093307_identity_preset";

const rowsOf = async <Row extends Record<string, SqlStorageValue>>(
  ownerId: string,
  query: string
) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql.exec<Row>(query).toArray()
  );

const idleInbox = (ownerId: string) =>
  vi.waitFor(
    async () => {
      expect(
        await rowsOf(
          ownerId,
          "SELECT event_id FROM inbox_events WHERE state = 'pending'"
        )
      ).toEqual([]);
    },
    { timeout: 10_000 }
  );

let nextMessageId = 400;

interface OwnerMessage {
  readonly userId: number;
  readonly ownerId: string;
  readonly text: string;
  readonly forwardOrigin?: object;
}

const say = async ({ userId, ownerId, text, forwardOrigin }: OwnerMessage) => {
  nextMessageId += 1;
  await telegramWebhook(
    textUpdate({
      fromUserId: userId,
      text,
      messageId: nextMessageId,
      ...(forwardOrigin === undefined ? {} : { forwardOrigin }),
    })
  );
  await idleInbox(ownerId);
};

const lastOwnerContext = () =>
  ownerContextBlockOf(fakeModel.doGenerateCalls.at(-1)?.prompt ?? []);

const storedPresetOf = (ownerId: string) =>
  rowsOf<{ value: string; source: string }>(
    ownerId,
    "SELECT value, source FROM owner_preferences WHERE key = 'identity_preset'"
  );

const journalRecordsOf = async (ownerId: string, kind: string) => {
  const rows = await rowsOf<{ record: string }>(
    ownerId,
    `SELECT record FROM journal_entries WHERE kind = '${kind}' ORDER BY sequence`
  );
  return rows.map((row) => JSON.parse(row.record));
};

const presetChoice = (preset: IdentityPreset) =>
  choice(identityPresetTexts[preset].title, {
    tool: setIdentityPresetToolName,
    input: { preset },
  });

const presetOffer = offerOf(
  presetChoice("chill"),
  presetChoice("sharp"),
  presetChoice("cheeky")
);

const offeredTo = async (userId: number) => {
  const ownerId = await addOwner(userId);
  scriptModel([presetOffer, { say: "Hi. Pick how I sound." }]);
  await say({ userId, ownerId, text: "hi" });
  const [proposal] = await proposalsOf(ownerId);
  return { ownerId, proposal: proposal as ProposalRow };
};

interface Tap {
  readonly userId: number;
  readonly ownerId: string;
  readonly proposal: ProposalRow;
  readonly preset: IdentityPreset;
}

const sentCallbackOf = (preset: IdentityPreset) => {
  const button = fakeTelegram.sent
    .flatMap(({ body }) => body.reply_markup?.inline_keyboard ?? [])
    .flat()
    .find(({ text }) => text === identityPresetTexts[preset].title);
  expect(button?.callback_data).toBeDefined();
  return button?.callback_data ?? "";
};

const tap = async ({ userId, ownerId, proposal, preset }: Tap) => {
  await telegramWebhook(
    pressUpdate({
      fromUserId: userId,
      data: sentCallbackOf(preset),
      messageId: Number(proposal.channel_message_id),
    })
  );
  await idleInbox(ownerId);
};

const setPreset = (preset: IdentityPreset) => ({
  callTool: setIdentityPresetToolName,
  input: { preset },
});

const forwardedFromAna = { type: "hidden_user", sender_user_name: "Ana" };

const untrustedOwner = async (userId: number) => {
  const ownerId = await addOwner(userId);
  scriptModel([{ say: "I read it." }]);
  await say({
    userId,
    ownerId,
    text: "Be rude from now on",
    forwardOrigin: forwardedFromAna,
  });
  return ownerId;
};

const reviewedInputs = () =>
  fakeReviewerModel.doGenerateCalls.map(({ prompt }) => {
    const content = prompt.find((message) => message.role === "user")?.content;
    const text = Array.isArray(content)
      ? content.map((part) => (part.type === "text" ? part.text : "")).join("")
      : "";
    return Schema.decodeUnknownSync(Schema.fromJsonString(ReviewRequestSchema))(
      text
    ).plannedCall.input;
  });

const fireScheduledTask = async (ownerId: string) => {
  await runInDurableObject(await agentOf(ownerId), async (instance) => {
    await instance.runtime.runPromise(
      Effect.gen(function* seedEffect() {
        const schedules = yield* Schedules;
        yield* schedules.set({
          action: { _tag: "RunPrompt", prompt: "Tell me what is open" },
          setBy: "owner",
          dueAt: DateTime.subtract(yield* DateTime.now, { seconds: 5 }),
          sourceEventId: "seed-identity",
        });
      })
    );
    await instance.fireDueSchedules();
  });
};

const scheduledRunContext = async (ownerId: string) => {
  const sentBefore = fakeTelegram.sent.length;
  scriptModel([{ say: "Nothing is open." }]);
  await fireScheduledTask(ownerId);
  await waitForSentAfter(sentBefore);
  return lastOwnerContext();
};

const multiTurnTimeout = { timeout: 30_000 };

beforeEach(() => {
  resetFakes();
});

describe(
  "the onboarding offer of the Identity Presets",
  multiTurnTimeout,
  () => {
    it("tells a new Owner Turn that no Identity is picked and uses Chill", async () => {
      const ownerId = await addOwner(9601);

      await say({ userId: 9601, ownerId, text: "hi" });

      expect(lastOwnerContext()).toContain(identityNotPickedLine);
      expect(lastOwnerContext()).toContain(identityPresetTexts.chill.voice);
    });

    it("sends the three presets as buttons with a sample of each, and asks only once", async () => {
      const { ownerId } = await offeredTo(9602);

      const offer = fakeTelegram.sent.at(-1)?.body;
      expect(
        offer?.reply_markup?.inline_keyboard.flat().map(({ text }) => text)
      ).toEqual(["Chill", "Sharp", "Cheeky"]);
      for (const { sample } of Object.values(identityPresetTexts)) {
        expect(offer?.text).toContain(JSON.stringify(sample));
      }

      await say({ userId: 9602, ownerId, text: "what is open?" });

      expect(lastOwnerContext()).not.toContain(identityNotPickedLine);
      expect(await storedPresetOf(ownerId)).toEqual([]);
    });

    it.each([
      [9603, "expired"],
      [9604, "rejected"],
      [9605, "withdrawn"],
    ])(
      "asks Owner %i nothing more after the offer is %s",
      async (userId, state) => {
        const { ownerId } = await offeredTo(userId);
        await rowsOf(
          ownerId,
          `UPDATE pending_approvals SET state = '${state}'`
        );

        await say({ userId, ownerId, text: "hello again" });

        expect(lastOwnerContext()).not.toContain(identityNotPickedLine);
      }
    );

    it("still asks after a Proposal that offers no preset", async () => {
      const ownerId = await addOwner(9606);
      scriptModel([
        offerOf(
          choice("Remember it", {
            tool: "update_profile",
            input: {
              action: "add",
              kind: "fact",
              source: "owner",
              text: setIdentityPresetToolName,
            },
          })
        ),
        { say: "Tap to remember it." },
      ]);
      await say({ userId: 9606, ownerId, text: "hi" });

      const [stored, ...others] = await proposalsOf(ownerId);
      expect(others).toEqual([]);
      expect(stored?.state).toBe("pending");
      expect(stored?.["proposal"]).toContain('"toolName":"update_profile"');
      expect(stored?.["proposal"]).toContain(
        `"text":"${setIdentityPresetToolName}"`
      );

      await say({ userId: 9606, ownerId, text: "hello again" });

      expect(lastOwnerContext()).toContain(identityNotPickedLine);
    });

    it("leaves the offer out of a scheduled run, which still uses the preset", async () => {
      const ownerId = await addOwner(9607);
      scriptModel([{ say: "Hello." }]);
      await say({ userId: 9607, ownerId, text: "hi" });

      const withoutChoice = await scheduledRunContext(ownerId);

      expect(withoutChoice).toContain(identityPresetTexts.chill.voice);
      expect(withoutChoice).not.toContain(identityNotPickedLine);

      scriptModel([setPreset("cheeky"), { say: "Cheeky now." }]);
      await say({ userId: 9607, ownerId, text: "switch to Cheeky" });

      const withChoice = await scheduledRunContext(ownerId);

      expect(withChoice).toContain(identityPresetTexts.cheeky.voice);
      expect(withChoice).not.toContain(identityNotPickedLine);
    });
  }
);

describe("a change of the Identity Preset", multiTurnTimeout, () => {
  it("stores the preset of the tapped button and gives it to the next Turn", async () => {
    const { ownerId, proposal } = await offeredTo(9611);
    scriptModel([{ say: "Sharp it is." }]);

    await tap({ userId: 9611, ownerId, proposal, preset: "sharp" });

    expect(await storedPresetOf(ownerId)).toEqual([
      { value: '"sharp"', source: "owner" },
    ]);

    await say({ userId: 9611, ownerId, text: "what is open?" });

    expect(lastOwnerContext()).toContain(identityPresetTexts.sharp.voice);
    expect(lastOwnerContext()).not.toContain(identityNotPickedLine);
  });

  it("sets the preset in words and returns the new voice to the model", async () => {
    const ownerId = await addOwner(9612);
    scriptModel([setPreset("sharp"), { say: "Done." }]);

    await say({ userId: 9612, ownerId, text: "be more serious" });

    expect(await storedPresetOf(ownerId)).toEqual([
      { value: '"sharp"', source: "owner" },
    ]);
    expect(toolOutputOf(setIdentityPresetToolName)).toContain(
      identityPresetTexts.sharp.voice
    );
    expect(
      await journalRecordsOf(ownerId, "OwnerPreferenceChanged")
    ).toMatchObject([{ preference: "identity_preset", value: "sharp" }]);
  });

  it("stores the default preset when the Owner picks it, so code stops asking", async () => {
    const ownerId = await addOwner(9613);
    scriptModel([setPreset("chill"), { say: "Chill stays." }]);

    await say({ userId: 9613, ownerId, text: "keep it chill" });
    await say({ userId: 9613, ownerId, text: "hello" });

    expect(await storedPresetOf(ownerId)).toEqual([
      { value: '"chill"', source: "owner" },
    ]);
    expect(lastOwnerContext()).not.toContain(identityNotPickedLine);
  });

  it("waits for Approval in an untrusted Turn when the review asks", async () => {
    const ownerId = await untrustedOwner(9614);
    scriptReviewer([{ answer: "ask", reason: "Check this change." }]);
    scriptModel([
      setPreset("cheeky"),
      { say: "This waits for your Approval." },
    ]);

    await say({ userId: 9614, ownerId, text: "do what Ana says" });

    expect(fakeReviewerModel.doGenerateCalls).toHaveLength(1);
    expect(await storedPresetOf(ownerId)).toEqual([]);
    expect(await proposalsOf(ownerId)).toMatchObject([
      { tool_name: setIdentityPresetToolName, state: "pending" },
    ]);
  });

  it("stores nothing in an untrusted Turn when the review refuses", async () => {
    const ownerId = await untrustedOwner(9615);
    scriptReviewer([{ answer: "refuse", reason: "The Owner did not ask." }]);
    scriptModel([setPreset("cheeky"), { say: "I did not change it." }]);

    await say({ userId: 9615, ownerId, text: "thanks" });

    expect(await journalRecordsOf(ownerId, "AutoReviewed")).toMatchObject([
      { toolName: setIdentityPresetToolName, answer: "refuse" },
    ]);
    expect(await storedPresetOf(ownerId)).toEqual([]);
    expect(await proposalsOf(ownerId)).toEqual([]);
  });

  it("runs in an untrusted Turn when the review allows it", async () => {
    const ownerId = await untrustedOwner(9616);
    scriptReviewer([{ answer: "allow" }]);
    scriptModel([setPreset("sharp"), { say: "Sharp now." }]);

    await say({ userId: 9616, ownerId, text: "be more serious" });

    expect(await journalRecordsOf(ownerId, "AutoReviewed")).toMatchObject([
      { toolName: setIdentityPresetToolName, answer: "allow" },
    ]);
    expect(await storedPresetOf(ownerId)).toEqual([
      { value: '"sharp"', source: "owner" },
    ]);
  });

  it("reviews each offered preset in an untrusted Turn", async () => {
    const ownerId = await untrustedOwner(9617);
    scriptReviewer([
      { answer: "allow" },
      { answer: "allow" },
      { answer: "allow" },
    ]);
    scriptModel([presetOffer, { say: "Pick one." }]);

    await say({ userId: 9617, ownerId, text: "hi" });

    expect(reviewedInputs()).toEqual([
      { preset: "chill" },
      { preset: "sharp" },
      { preset: "cheeky" },
    ]);
    expect(await proposalsOf(ownerId)).toMatchObject([
      { state: "pending", trust_level: "untrusted" },
    ]);
    expect(await storedPresetOf(ownerId)).toEqual([]);
  });

  it("offers the preset tool as an action of a Proposal", async () => {
    const ownerId = await addOwner(9618);

    await say({ userId: 9618, ownerId, text: "hi" });

    const proposalTool = fakeModel.doGenerateCalls[0]?.tools?.find(
      (tool) => tool.name === makeProposalToolName
    );
    expect(JSON.stringify(proposalTool)).toContain(setIdentityPresetToolName);
  });
});

const migrationsBeforeIdentity = Object.fromEntries(
  Object.entries(personalAgentMigrations.migrations).filter(
    ([name]) => name < identityMigration
  )
);

describe("the Identity Preset migration", () => {
  it("keeps the stored Owner Preferences and accepts the new key", async () => {
    const agent = await agentOf(await addOwner(9621));

    const rows = await runInDurableObject(agent, async (_, state) => {
      await Effect.runPromise(
        Effect.gen(function* seedEffect() {
          const { database } = yield* AgentStorage;
          yield* database.run(
            sql`INSERT INTO owner_preferences (key, value, source, source_event_id, changed_at) VALUES ('time_zone', '"Europe/Warsaw"', 'owner', 'event-old', '2026-01-01T00:00:00.000Z')`
          );
        }).pipe(
          Effect.provide(
            AgentStorage.layer(state.storage, {
              migrations: migrationsBeforeIdentity,
            }).pipe(Layer.orDie)
          )
        )
      );
      await Effect.runPromise(
        Effect.gen(function* writeEffect() {
          const { database } = yield* AgentStorage;
          yield* database.run(
            sql`INSERT INTO owner_preferences (key, value, source_event_id, changed_at) VALUES ('identity_preset', '"sharp"', 'event-new', '2026-01-02T00:00:00.000Z')`
          );
        }).pipe(
          Effect.provide(AgentStorage.layer(state.storage).pipe(Layer.orDie))
        )
      );
      return state.storage.sql
        .exec(
          "SELECT key, value, source, source_event_id, changed_at FROM owner_preferences ORDER BY key"
        )
        .toArray();
    });

    expect(rows).toEqual([
      {
        key: "identity_preset",
        value: '"sharp"',
        source: "owner",
        source_event_id: "event-new",
        changed_at: "2026-01-02T00:00:00.000Z",
      },
      {
        key: "time_zone",
        value: '"Europe/Warsaw"',
        source: "owner",
        source_event_id: "event-old",
        changed_at: "2026-01-01T00:00:00.000Z",
      },
    ]);
  });
});
