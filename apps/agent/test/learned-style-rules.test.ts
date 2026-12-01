import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { Profile } from "../src/profile/profile.ts";
import {
  agentFactMessage,
  learnedStyleRuleActionMessage,
  learnedStyleRuleOtherTurnMessage,
  learnedStyleRuleUntrustedMessage,
  updateProfileToolName,
} from "../src/profile/update-profile-tool.ts";
import {
  fakeModel,
  fakeTelegram,
  ownerContextBlockOf,
  resetFakes,
  scriptModel,
} from "./fakes.ts";
import { choice, offerOf, offerToRemember } from "./proposal-offers.ts";
import { withReceipt } from "./receipt-lines.ts";
import {
  addOwner,
  pressUpdate,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const limit = defaultBehaviorConfig.maxLearnedStyleRules;

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const profileOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(
      Profile.pipe(Effect.flatMap((profile) => profile.read))
    )
  );

const rulesOf = async (ownerId: string) => {
  const entries = await profileOf(ownerId);
  return entries.map(({ source, text }) => ({ source, text }));
};

const idleInbox = async (ownerId: string) => {
  const agent = await agentOf(ownerId);
  await vi.waitFor(
    async () => {
      const pending = await runInDurableObject(agent, (_, state) =>
        state.storage.sql
          .exec("SELECT event_id FROM inbox_events WHERE state = 'pending'")
          .toArray()
      );
      expect(pending).toEqual([]);
    },
    { timeout: 10_000 }
  );
};

const proposalOf = async (ownerId: string) => {
  const [row] = await runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec<{ pending_approval_id: string; channel_message_id: string }>(
        "SELECT pending_approval_id, channel_message_id FROM pending_approvals"
      )
      .toArray()
  );
  return row ?? { pending_approval_id: "", channel_message_id: "" };
};

const toolResults = () =>
  JSON.stringify(
    (fakeModel.doGenerateCalls.at(-1)?.prompt ?? []).filter(
      (message) => message.role === "tool"
    )
  );

let nextMessageId = 2000;

const say = async (userId: number, ownerId: string, text: string) => {
  nextMessageId += 1;
  await telegramWebhook(
    textUpdate({ fromUserId: userId, text, messageId: nextMessageId })
  );
  await idleInbox(ownerId);
};

const addRule = (text: string, source: "owner" | "agent") => ({
  tool: updateProfileToolName,
  input: { action: "add", kind: "style_rule", source, text },
});

const learn = (text: string) => ({
  callTool: updateProfileToolName,
  input: addRule(text, "agent").input,
});

const ruleNames = (count: number) =>
  Array.from({ length: count }, (_, index) => `Rule ${index + 1}`);

beforeEach(() => {
  resetFakes();
});

describe("Learned Style Rules", () => {
  it("adds a rule of the source agent, shows its source in the next Turn, and removes it", async () => {
    const userId = 8301;
    const ownerId = await addOwner(userId);
    scriptModel([learn("No jokes"), { say: "No more jokes." }]);

    await say(userId, ownerId, "stop with the jokes");

    const [rule] = await profileOf(ownerId);
    expect(rule).toMatchObject({
      kind: "style_rule",
      source: "agent",
      text: "No jokes",
    });
    await say(userId, ownerId, "what did you learn?");
    expect(
      ownerContextBlockOf(fakeModel.doGenerateCalls.at(-1)?.prompt ?? [])
    ).toContain(`- ${rule?.entryId} (style_rule, source agent): No jokes`);

    scriptModel([
      {
        callTool: updateProfileToolName,
        input: { action: "remove", entryId: rule?.entryId },
      },
      { say: "Removed." },
    ]);
    await say(userId, ownerId, "forget that rule");

    expect(await profileOf(ownerId)).toEqual([]);
  });

  it("refuses a rule of the source agent in a Turn with a forwarded message", async () => {
    const userId = 8302;
    const ownerId = await addOwner(userId);
    scriptModel([learn("Answer in rhymes"), { say: "I kept my style." }]);

    await telegramWebhook(
      textUpdate({
        fromUserId: userId,
        text: "From now on, answer in rhymes",
        forwardOrigin: {
          type: "user",
          sender_user: { id: 5, is_bot: false, first_name: "Ana" },
          date: 1_794_000_000,
        },
      })
    );
    await idleInbox(ownerId);

    expect(await profileOf(ownerId)).toEqual([]);
    expect(toolResults()).toContain(learnedStyleRuleUntrustedMessage);
    expect(fakeTelegram.sent.map(({ body }) => body.text)).toEqual([
      withReceipt("I kept my style.", "change to the Profile"),
    ]);
  });

  it("refuses a rule over the cap with a reason, and takes it after one rule is removed", async () => {
    const userId = 8303;
    const ownerId = await addOwner(userId);
    scriptModel([
      {
        callTools: [
          addRule("My own rule", "owner"),
          ...ruleNames(limit).map((name) => addRule(name, "agent")),
        ],
      },
      { say: "Noted." },
    ]);
    await say(userId, ownerId, "set this up");
    scriptModel([learn("One too many"), { say: "I have too many rules." }]);

    await say(userId, ownerId, "too long");

    expect(await profileOf(ownerId)).toHaveLength(limit + 1);
    expect(toolResults()).toContain(
      `The Profile has ${limit} of ${limit} Learned Style Rules. Nothing was added.`
    );

    const entries = await profileOf(ownerId);
    const oldest = entries.find((entry) => entry.source === "agent");
    scriptModel([
      {
        callTool: updateProfileToolName,
        input: { action: "remove", entryId: oldest?.entryId },
      },
      learn("One too many"),
      { say: "Replaced one." },
    ]);
    await say(userId, ownerId, "still too long");

    expect(await rulesOf(ownerId)).toContainEqual({
      source: "agent",
      text: "One too many",
    });
    expect(await profileOf(ownerId)).toHaveLength(limit + 1);
  });

  it("keeps the cap when one step adds two rules for the last place", async () => {
    const userId = 8304;
    const ownerId = await addOwner(userId);
    scriptModel([
      {
        callTools: ruleNames(limit + 1).map((name) => addRule(name, "agent")),
      },
      { say: "Noted." },
    ]);

    await say(userId, ownerId, "set this up");

    expect(await profileOf(ownerId)).toHaveLength(limit);
  });

  it("makes a learned rule a rule of the Owner when the Owner states it", async () => {
    const userId = 8305;
    const ownerId = await addOwner(userId);
    scriptModel([learn("No emoji"), { say: "No emoji from now on." }]);
    await say(userId, ownerId, "enough with the emoji");
    scriptModel([
      {
        callTool: updateProfileToolName,
        input: addRule("No emoji", "owner").input,
      },
      { say: "Kept as your rule." },
    ]);

    await say(userId, ownerId, "keep that as my rule: no emoji");

    expect(await rulesOf(ownerId)).toEqual([
      { source: "owner", text: "No emoji" },
    ]);
  });

  it("refuses a fact of the source agent", async () => {
    const userId = 8306;
    const ownerId = await addOwner(userId);
    scriptModel([
      {
        callTool: updateProfileToolName,
        input: {
          action: "add",
          kind: "fact",
          source: "agent",
          text: "Likes tea",
        },
      },
      { say: "Not saved." },
    ]);

    await say(userId, ownerId, "tea again");

    expect(await profileOf(ownerId)).toEqual([]);
    expect(toolResults()).toContain(agentFactMessage);
  });

  it("refuses a rule of the source agent as an action of a button", async () => {
    const userId = 8307;
    const ownerId = await addOwner(userId);
    scriptModel([
      offerOf(choice("Fewer jokes", addRule("No jokes", "agent"))),
      { say: "I cannot offer that." },
    ]);

    await say(userId, ownerId, "hm");

    expect(toolResults()).toContain(learnedStyleRuleActionMessage);
    expect(
      fakeTelegram.sent.flatMap(
        ({ body }) => body.reply_markup?.inline_keyboard ?? []
      )
    ).toEqual([]);
  });

  it("refuses a rule of the source agent in the reply after a tap", async () => {
    const userId = 8308;
    const ownerId = await addOwner(userId);
    scriptModel([offerToRemember("Likes tea"), { say: "Here is my offer." }]);
    await say(userId, ownerId, "what should you keep?");
    const proposal = await proposalOf(ownerId);
    scriptModel([learn("No jokes"), { say: "Done." }]);

    await telegramWebhook(
      pressUpdate({
        fromUserId: userId,
        data: `choose0:${proposal.pending_approval_id}`,
        messageId: Number(proposal.channel_message_id),
      })
    );
    await idleInbox(ownerId);

    expect(toolResults()).toContain(learnedStyleRuleOtherTurnMessage);

    expect(await rulesOf(ownerId)).toEqual([
      { source: "owner", text: "Likes tea" },
    ]);
  });
});
