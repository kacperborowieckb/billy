import { env, runInDurableObject } from "cloudflare:test";
import { Effect } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { OwnerIdSchema } from "../src/owner-id.ts";
import { Conversation } from "../src/personal-agent/conversation.ts";
import { Inbox } from "../src/personal-agent/inbox.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import {
  fakeModel,
  fakeReplyPrefix,
  fakeTelegram,
  ownerTextsOf,
  resetFakes,
} from "./fakes.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";

const repliedToMessageId = 987_654;

const agentOf = (ownerId: string) =>
  personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId));

const inPersonalAgent = async <A, E>(
  ownerId: string,
  effect: Effect.Effect<A, E, Inbox | Conversation>
) =>
  runInDurableObject(await agentOf(ownerId), (instance) =>
    instance.runtime.runPromise(effect)
  );

const inboxRowsOf = async (ownerId: string) =>
  runInDurableObject(await agentOf(ownerId), (_, state) =>
    state.storage.sql
      .exec(
        "SELECT replied_to_channel_message_id AS repliedTo, state FROM inbox_events"
      )
      .toArray()
  );

const ownerMessage = (channelMessageId: string) => ({
  _tag: "OwnerMessage" as const,
  channel: "telegram" as const,
  channelUpdateId: `update-${channelMessageId}`,
  conversationId: "7",
  channelMessageId,
  text: `message ${channelMessageId}`,
  sentAt: "2026-11-15T10:00:00.000Z",
});

beforeEach(() => {
  resetFakes();
});

describe("the message that an Owner message replies to", () => {
  it("stays on the Inbox row of each message of a Burst", async () => {
    const ownerId = await addOwner(100_425);

    const { pending, linked } = await inPersonalAgent(
      ownerId,
      Effect.gen(function* storeBurstEffect() {
        const inbox = yield* Inbox;
        yield* inbox.store({
          ...ownerMessage("71"),
          repliedToChannelMessageId: "60",
        });
        yield* inbox.store(ownerMessage("72"));
        yield* inbox.store({
          ...ownerMessage("73"),
          repliedToChannelMessageId: "61",
        });
        const stored = yield* inbox.pending;
        return {
          pending: stored,
          linked: yield* inbox.ownerMessagesWithIds(
            stored.map((event) => event.eventId)
          ),
        };
      })
    );

    for (const events of [pending, linked]) {
      expect(events).toMatchObject([
        { channelMessageId: "71", repliedToChannelMessageId: "60" },
        { channelMessageId: "72" },
        { channelMessageId: "73", repliedToChannelMessageId: "61" },
      ]);
      expect(events[1]).not.toHaveProperty("repliedToChannelMessageId");
    }
  });

  it("is stored from the webhook and changes no model input, Delivery, or stored Turn", async () => {
    const ownerId = await addOwner(100_426);

    await telegramWebhook(
      textUpdate({
        fromUserId: 100_426,
        text: "that one",
        replyToMessageId: repliedToMessageId,
      })
    );
    await vi.waitFor(
      async () =>
        expect(await inboxRowsOf(ownerId)).toEqual([
          { repliedTo: String(repliedToMessageId), state: "done" },
        ]),
      { timeout: 10_000 }
    );

    const prompt = fakeModel.doGenerateCalls[0]?.prompt ?? [];
    expect(ownerTextsOf(prompt)).toEqual(["that one"]);
    expect(JSON.stringify(prompt)).not.toContain(String(repliedToMessageId));
    expect(fakeTelegram.sent.map((sent) => sent.body)).toEqual([
      { chat_id: 100_426, text: `${fakeReplyPrefix}that one` },
    ]);
    const history = await inPersonalAgent(
      ownerId,
      Conversation.pipe(Effect.flatMap((conversation) => conversation.history))
    );
    expect(history).toMatchObject([{ role: "user" }, { role: "assistant" }]);
    expect(JSON.stringify(history)).toContain(`${fakeReplyPrefix}that one`);
    expect(JSON.stringify(history)).not.toContain(String(repliedToMessageId));
  });
});
