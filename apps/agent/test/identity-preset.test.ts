import { runInDurableObject } from "cloudflare:test";
import { DateTime, Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { offerVoicesToolName } from "../src/onboarding/offer-voices-tool-name.ts";
import { identityPresetTexts } from "../src/preferences/identity-preset.ts";
import type { IdentityPreset } from "../src/preferences/identity-preset.ts";
import { Schedules } from "../src/schedule/schedules.ts";
import { settingsToolName } from "../src/settings/settings-names.ts";
import { storeAsBeforeOneSettingsTool } from "./earlier-setting-records.ts";
import {
  fakeModel,
  fakeTelegram,
  ownerContextBlockOf,
  resetFakes,
  scriptModel,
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
    tool: settingsToolName,
    input: { op: "identity_preset", preset },
  });

const presetOffer = offerOf(
  presetChoice("friendly"),
  presetChoice("professional"),
  presetChoice("witty")
);

const voiceCardOffer = { callTool: offerVoicesToolName, input: {} };

const exactCardText = [
  "how should i sound?",
  "",
  "Friendly: hey, gym didn't happen twice this week, want to try thursday?",
  "Professional: You missed two gym sessions this week. Shall I move one to Thursday?",
  "Motivating: two misses, no big deal, thursday is yours, let's get one in",
  "Witty: the gym is starting to forget your face, thursday?",
  "",
  'say "shorter" or "more detail" any time',
].join("\n");

const storeWithEarlierVoices = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) => {
    state.storage.sql.exec(
      `UPDATE pending_approvals SET proposal = replace(replace(replace(proposal, '"preset":"friendly"', '"preset":"chill"'), '"preset":"professional"', '"preset":"sharp"'), '"preset":"witty"', '"preset":"cheeky"')`
    );
    return state.storage.sql
      .exec<{ proposal: string }>("SELECT proposal FROM pending_approvals")
      .one().proposal;
  });

const offeredTo = async (
  userId: number,
  offer: typeof voiceCardOffer | typeof presetOffer = voiceCardOffer
) => {
  const ownerId = await addOwner(userId);
  scriptModel([offer, { say: "hi" }]);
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
  callTool: settingsToolName,
  input: { op: "identity_preset", preset },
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

describe("the card with the voices", multiTurnTimeout, () => {
  it("sends the voice card that code writes, with one button for each voice", async () => {
    const { ownerId } = await offeredTo(100_054);

    const offer = fakeTelegram.sent.at(-1)?.body;
    expect(
      offer?.reply_markup?.inline_keyboard.flat().map(({ text }) => text)
    ).toEqual(["Friendly", "Professional", "Motivating", "Witty"]);
    expect(offer?.text).toBe(exactCardText);
    expect(await storedPresetOf(ownerId)).toEqual([]);
  });

  it("sends the text that the model writes with the voice card when its last step is empty", async () => {
    const ownerId = await addOwner(100_083);
    scriptModel([
      {
        callTools: [{ tool: offerVoicesToolName, input: {} }],
        say: "Sure, I can keep that for you.",
      },
      { say: "" },
    ]);

    await say({ userId: 100_083, ownerId, text: "can you keep notes?" });

    expect(fakeTelegram.sent.slice(-2).map(({ body }) => body.text)).toEqual([
      "Sure, I can keep that for you.",
      exactCardText,
    ]);
  });

  it("keeps a card from before the settings tool usable, with its earlier voice", async () => {
    const userId = 100_068;
    const { ownerId, proposal } = await offeredTo(userId, presetOffer);
    await storeWithEarlierVoices(ownerId);
    const stored = await storeAsBeforeOneSettingsTool(ownerId, {
      table: "pending_approvals",
      column: "proposal",
      op: "identity_preset",
      earlierName: "set_identity_preset",
    });
    expect(stored).toContain(
      '"toolName":"set_identity_preset","frozenInput":{"preset":"sharp"}'
    );

    await say({ userId, ownerId, text: "what is open?" });

    scriptModel([{ say: "ok" }]);
    await tap({ userId, ownerId, proposal, preset: "professional" });

    expect(await storedPresetOf(ownerId)).toEqual([
      { value: '"professional"', source: "owner" },
    ]);
  });

  it("uses the preset in a scheduled run", async () => {
    const ownerId = await addOwner(100_059);
    scriptModel([{ say: "Hello." }]);
    await say({ userId: 100_059, ownerId, text: "hi" });

    const withoutChoice = await scheduledRunContext(ownerId);

    expect(withoutChoice).toContain(identityPresetTexts.friendly.voice);

    scriptModel([setPreset("witty"), { say: "Witty now." }]);
    await say({ userId: 100_059, ownerId, text: "switch to Witty" });

    const withChoice = await scheduledRunContext(ownerId);

    expect(withChoice).toContain(identityPresetTexts.witty.voice);
  });
});

describe("a change of the Identity Preset", multiTurnTimeout, () => {
  it("stores the preset of the tapped button and gives it to the next Turn", async () => {
    const { ownerId, proposal } = await offeredTo(100_060);
    scriptModel([{ say: "Professional it is." }]);

    await tap({ userId: 100_060, ownerId, proposal, preset: "professional" });

    expect(await storedPresetOf(ownerId)).toEqual([
      { value: '"professional"', source: "owner" },
    ]);

    await say({ userId: 100_060, ownerId, text: "what is open?" });

    expect(lastOwnerContext()).toContain(
      identityPresetTexts.professional.voice
    );
  });

  it("sets the preset in words and returns the new voice to the model", async () => {
    const ownerId = await addOwner(100_061);
    scriptModel([setPreset("professional"), { say: "Done." }]);

    await say({ userId: 100_061, ownerId, text: "be more serious" });

    expect(await storedPresetOf(ownerId)).toEqual([
      { value: '"professional"', source: "owner" },
    ]);
    expect(toolOutputOf(settingsToolName)).toContain(
      identityPresetTexts.professional.voice
    );
    expect(
      await journalRecordsOf(ownerId, "OwnerPreferenceChanged")
    ).toMatchObject([{ preference: "identity_preset", value: "professional" }]);
  });

  it("runs a preset with no review and no Receipt line in an untrusted Turn, because it is a Bounded value", async () => {
    const ownerId = await untrustedOwner(100_063);
    scriptModel([setPreset("professional"), { say: "Professional now." }]);

    await say({ userId: 100_063, ownerId, text: "be more serious" });

    expect(await journalRecordsOf(ownerId, "AutoReviewed")).toEqual([]);
    expect(await storedPresetOf(ownerId)).toEqual([
      { value: '"professional"', source: "owner" },
    ]);
    expect(fakeTelegram.sent.at(-1)?.body.text).toBe("Professional now.");
  });
});
