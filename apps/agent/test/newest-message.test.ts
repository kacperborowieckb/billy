import { env, runInDurableObject } from "cloudflare:test";
import { Effect, Layer } from "effect";
import type { ManagedRuntime } from "effect";
import { describe, expect, it } from "vitest";

import { Channel } from "../src/channels/channel.ts";
import type { Delivery } from "../src/channels/channel.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { destinationOf } from "../src/personal-agent/delivery-send.ts";
import { newestMessageChannel } from "../src/personal-agent/newest-message-channel.ts";
import { OwnerChannelConversation } from "../src/personal-agent/owner-channel-conversation.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import type { PersonalAgent } from "../src/personal-agent/personal-agent.ts";
import { receiveEvent } from "../src/personal-agent/receive-event.ts";

const conversationId = "7001";

const unused = () => Effect.die(new Error("The test does not call this"));

const channelAnswering = (delivery: Delivery) =>
  Layer.succeed(
    Channel,
    Channel.of({
      name: "telegram",
      send: () => Effect.succeed(delivery),
      sendWithApprovals: unused,
      editApprovalMessage: unused,
      editUndoMessage: unused,
      showLineSelection: unused,
      sendDocument: unused,
      sendFile: unused,
      sendPicture: unused,
      sendAlbum: unused,
      sendPageCard: unused,
      sendOwnerProofLink: unused,
      showsOwnerProofLinks: true,
      answerPress: unused,
      react: unused,
      allowedReaction: (emoji) => emoji,
      reactionChoices: [],
      showTyping: unused,
    })
  );

const ownerMessage = (
  messageId: string,
  sentAt = "2026-11-30T09:00:00.000Z"
) => ({
  _tag: "OwnerMessage" as const,
  channel: "telegram" as const,
  channelUpdateId: `update-${messageId}`,
  conversationId,
  channelMessageId: messageId,
  text: `message ${messageId}`,
  sentAt,
});

const sendAnswered = (delivery: Delivery) =>
  Channel.pipe(
    Effect.flatMap((channel) => channel.send({ conversationId, text: "Done" })),
    Effect.provide(newestMessageChannel),
    Effect.provide(channelAnswering(delivery))
  );

const newestOf = (candidates: readonly string[]) =>
  OwnerChannelConversation.pipe(
    Effect.flatMap((ownerConversation) =>
      Effect.all(
        candidates.map((candidate) =>
          ownerConversation
            .isNewestMessage("telegram", conversationId, candidate)
            .pipe(Effect.map((isNewest) => (isNewest ? [candidate] : [])))
        )
      )
    ),
    Effect.map((found) => found.flat())
  );

type AgentServices = ManagedRuntime.ManagedRuntime.Services<
  PersonalAgent["runtime"]
>;

const inAgent = async <A, E>(
  ownerId: string,
  scenario: Effect.Effect<A, E, AgentServices>
) =>
  runInDurableObject(
    await personalAgentFor(env.PERSONAL_AGENT, OwnerIdSchema.make(ownerId)),
    (instance) => instance.runtime.runPromise(scenario)
  );

describe("The newest message of the Owner Channel Conversation", () => {
  it("is the Owner message until the agent sends a message after it", async () => {
    const newest = await inAgent(
      "newest-after-send",
      Effect.gen(function* scenario() {
        yield* receiveEvent(ownerMessage("31"));
        const beforeSend = yield* newestOf(["31", "32"]);
        yield* sendAnswered({ _tag: "Confirmed", channelMessageId: "32" });
        return { beforeSend, afterSend: yield* newestOf(["31", "32"]) };
      })
    );

    expect(newest).toEqual({ beforeSend: ["31"], afterSend: ["32"] });
  });

  it("is a later Owner message once it is stored", async () => {
    const newest = await inAgent(
      "newest-later-owner-message",
      Effect.gen(function* scenario() {
        yield* receiveEvent(ownerMessage("31", "2026-11-30T09:00:01.000Z"));
        yield* receiveEvent(ownerMessage("33", "2026-11-30T09:00:02.000Z"));
        return yield* newestOf(["31", "33"]);
      })
    );

    expect(newest).toEqual(["33"]);
  });

  it("is unknown after a failed send, so the next reply quotes", async () => {
    const newest = await inAgent(
      "newest-after-failed-send",
      Effect.gen(function* scenario() {
        yield* receiveEvent(ownerMessage("31"));
        yield* sendAnswered({
          _tag: "Failed",
          reason: "Telegram could not be reached",
        });
        return yield* newestOf(["31"]);
      })
    );

    expect(newest).toEqual([]);
  });

  it("does not go back to an Owner message when its webhook comes again", async () => {
    const newest = await inAgent(
      "newest-after-duplicate",
      Effect.gen(function* scenario() {
        yield* receiveEvent(ownerMessage("31"));
        yield* sendAnswered({ _tag: "Confirmed", channelMessageId: "32" });
        yield* receiveEvent(ownerMessage("31"));
        return yield* newestOf(["31", "32"]);
      })
    );

    expect(newest).toEqual(["32"]);
  });

  it("is unknown when an older Owner message arrives after a newer one", async () => {
    const newest = await inAgent(
      "newest-after-late-webhook",
      Effect.gen(function* scenario() {
        yield* receiveEvent(ownerMessage("33", "2026-11-30T09:00:05.000Z"));
        yield* receiveEvent(ownerMessage("31", "2026-11-30T09:00:01.000Z"));
        const afterLate = yield* newestOf(["31", "33"]);
        yield* receiveEvent(ownerMessage("34", "2026-11-30T09:00:09.000Z"));
        return { afterLate, afterNext: yield* newestOf(["31", "33", "34"]) };
      })
    );

    expect(newest).toEqual({ afterLate: [], afterNext: ["34"] });
  });

  it("follows arrival order for Owner messages with the same send time", async () => {
    const newest = await inAgent(
      "newest-same-second",
      Effect.gen(function* scenario() {
        yield* receiveEvent(ownerMessage("31", "2026-11-30T09:00:05.000Z"));
        yield* receiveEvent(ownerMessage("33", "2026-11-30T09:00:05.000Z"));
        return yield* newestOf(["31", "33"]);
      })
    );

    expect(newest).toEqual(["33"]);
  });

  it("keeps a confirmed send confirmed and clears the newest message when its record fails", async () => {
    const recorded: (string | undefined)[] = [];
    const failingRecord = Layer.succeed(OwnerChannelConversation, {
      remember: unused,
      recordSent: (_channel, _conversationId, channelMessageId) =>
        channelMessageId === undefined
          ? Effect.sync(() => {
              recorded.push(channelMessageId);
            })
          : Effect.die(new Error("storage is not available")),
      isNewestMessage: unused,
      of: unused,
      channelsWithConversation: unused(),
    });
    const delivery = await Effect.runPromise(
      Channel.pipe(
        Effect.flatMap((channel) =>
          channel.send({ conversationId, text: "Done" })
        ),
        Effect.provide(newestMessageChannel),
        Effect.provide(
          Layer.merge(
            channelAnswering({ _tag: "Confirmed", channelMessageId: "32" }),
            failingRecord
          )
        )
      )
    );

    expect(delivery).toEqual({ _tag: "Confirmed", channelMessageId: "32" });
    expect(recorded).toEqual([undefined]);
  });

  it("quotes the Owner message when the newest message cannot be read", async () => {
    const failingRead = Layer.succeed(OwnerChannelConversation, {
      remember: unused,
      recordSent: unused,
      isNewestMessage: () => Effect.die(new Error("storage is not available")),
      of: unused,
      channelsWithConversation: unused(),
    });
    const destination = await Effect.runPromise(
      destinationOf({
        ...ownerMessage("31"),
        eventId: "event-31",
        sequence: 1,
        receivedAt: "2026-11-30T09:00:00.000Z",
        state: "pending",
      }).pipe(
        Effect.provide(
          Layer.merge(
            failingRead,
            channelAnswering({ _tag: "Failed", reason: "not sent" })
          )
        )
      )
    );

    expect(destination).toEqual({ conversationId, inReplyTo: "31" });
  });
});
