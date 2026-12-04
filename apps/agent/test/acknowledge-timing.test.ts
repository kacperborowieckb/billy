import { env, runInDurableObject } from "cloudflare:test";
import { Clock, DateTime, Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { Channel } from "../src/channels/channel.ts";
import type { Delivery } from "../src/channels/channel.ts";
import { Channels } from "../src/channels/channels.ts";
import { TypingNotShown } from "../src/channels/typing-not-shown.ts";
import { OwnerIdSchema } from "../src/owner-id.ts";
import { whileAcknowledging } from "../src/personal-agent/acknowledge.ts";
import { personalAgentFor } from "../src/personal-agent/personal-agent.ts";
import { takeTurn } from "../src/personal-agent/turn.ts";
import { Redactor } from "../src/tracing/redactor.ts";
import {
  fakeBurstWait,
  fakeModel,
  fakeTelegram,
  holdModel,
  resetFakes,
} from "./fakes.ts";
import { addOwner, telegramWebhook, textUpdate } from "./telegram-requests.ts";
import { fakeTurnServicesOf } from "./worker.ts";

const repeatMillis = 4000;
const conversationId = "1";

type SignalAnswer = Effect.Effect<void, TypingNotShown>;

const confirmedAfterFiveIntervals = TestClock.adjust(5 * repeatMillis).pipe(
  Effect.as<Delivery>({ _tag: "Confirmed", channelMessageId: "1" })
);

const unused = () => Effect.die(new Error("Acknowledge does not call this"));

const withRecordedTyping = <A>(
  scenario: (
    signalledAt: readonly number[]
  ) => Effect.Effect<A, never, Channel | Redactor>,
  answers: readonly SignalAnswer[] = []
) => {
  const signalledAt: number[] = [];
  const channel = Layer.succeed(
    Channel,
    Channel.of({
      name: "telegram",
      showTyping: Effect.fnUntraced(function* recordSignal() {
        signalledAt.push(yield* Clock.currentTimeMillis);
        yield* answers[signalledAt.length - 1] ?? Effect.void;
      }),
      send: () => confirmedAfterFiveIntervals,
      sendWithApprovals: () =>
        confirmedAfterFiveIntervals.pipe(
          Effect.as({
            _tag: "Confirmed",
            channelMessageId: "1",
            approvalMessages: [],
          })
        ),
      react: () => confirmedAfterFiveIntervals,
      editApprovalMessage: unused,
      sendDocument: unused,
      sendOwnerProofLink: unused,
      showsOwnerProofLinks: true,
      answerPress: unused,
      allowedReaction: (emoji) => emoji,
      reactionChoices: [],
    })
  );
  return Effect.runPromise(
    scenario(signalledAt).pipe(
      Effect.provide(
        Layer.mergeAll(channel, Redactor.layer([]), TestClock.layer())
      )
    )
  );
};

const acknowledged = <A, R>(effect: Effect.Effect<A, never, R>) =>
  effect.pipe(whileAcknowledging(conversationId, repeatMillis));

const sends = {
  "a reply": Channel.pipe(
    Effect.flatMap((channel) => channel.send({ conversationId, text: "Done" }))
  ),
  "a reply with Approvals": Channel.pipe(
    Effect.flatMap((channel) =>
      channel.sendWithApprovals({
        conversationId,
        text: "Done",
        approvals: [{ pendingApprovalId: "approval", summary: "Keep a word" }],
      })
    )
  ),
  "a reaction": Channel.pipe(
    Effect.flatMap((channel) =>
      channel.react({ conversationId, channelMessageId: "1", emoji: "👍" })
    )
  ),
};

describe("Acknowledge: the time of the typing signal", () => {
  it("shows typing at once, before the work starts", async () => {
    const seenByWork = await withRecordedTyping((signalledAt) =>
      acknowledged(Effect.sync(() => [...signalledAt]))
    );

    expect(seenByWork).toEqual([0]);
  });

  it("repeats typing each interval and stops when the work ends", async () => {
    const times = await withRecordedTyping((signalledAt) =>
      Effect.gen(function* repeatEffect() {
        yield* acknowledged(TestClock.adjust(3 * repeatMillis));
        yield* TestClock.adjust(5 * repeatMillis);
        return signalledAt;
      })
    );

    expect(times).toEqual([0, 4000, 8000, 12_000]);
  });

  it("keeps the cadence when an answer is slow, so the next signal follows sooner", async () => {
    const times = await withRecordedTyping(
      (signalledAt) =>
        acknowledged(TestClock.adjust(2 * repeatMillis)).pipe(
          Effect.as(signalledAt)
        ),
      [Effect.void, Effect.sleep(1500)]
    );

    expect(times).toEqual([0, 4000, 8000]);
  });

  it("gives up a signal with no answer after one interval and goes on", async () => {
    const times = await withRecordedTyping(
      (signalledAt) =>
        acknowledged(TestClock.adjust(3 * repeatMillis)).pipe(
          Effect.as(signalledAt)
        ),
      [Effect.never]
    );

    expect(times).toEqual([0, 8000, 12_000]);
  });

  it("goes on after a refused signal", async () => {
    const times = await withRecordedTyping(
      (signalledAt) =>
        acknowledged(TestClock.adjust(repeatMillis)).pipe(
          Effect.as(signalledAt)
        ),
      [Effect.fail(new TypingNotShown({ reason: "refused" }))]
    );

    expect(times).toEqual([0, 4000]);
  });

  it("does not make the work wait for a signal with no answer", async () => {
    const endedAt = await withRecordedTyping(
      () => acknowledged(Clock.currentTimeMillis),
      [Effect.never]
    );

    expect(endedAt).toBe(0);
  });

  it.each(Object.entries(sends))(
    "shows no typing from the start of %s, also while its confirmation is slow",
    async (_, send) => {
      const times = await withRecordedTyping((signalledAt) =>
        acknowledged(
          TestClock.adjust(repeatMillis).pipe(Effect.andThen(send))
        ).pipe(Effect.as(signalledAt))
      );

      expect(times).toEqual([0, 4000]);
    }
  );
});

describe("Acknowledge: the typing signal of an Owner message Turn", () => {
  beforeEach(() => {
    resetFakes();
    fakeBurstWait.quietMillis = 60_000;
    fakeBurstWait.maxWaitMillis = 60_000;
  });

  it("shows typing with no wait, repeats it at the interval of its Behavior Config, and stops at the reply", async () => {
    const ownerId = OwnerIdSchema.make(await addOwner(12_201));
    const releaseModel = holdModel();
    await telegramWebhook(textUpdate({ fromUserId: 12_201, text: "slow one" }));
    const typingRepeatMillis = 7000;
    const signalledAt: number[] = [];

    const messageStoredBy = DateTime.toEpochMillis(DateTime.nowUnsafe());

    const turn = Effect.gen(function* turnEffect() {
      yield* TestClock.setTime(messageStoredBy);
      const startedAt = yield* Clock.currentTimeMillis;
      const running = yield* takeTurn(ownerId, {
        ...defaultBehaviorConfig,
        burstQuietMillis: 0,
        typingRepeatMillis,
      }).pipe(
        Effect.updateService(Channels, (channels) =>
          Channels.of({
            adapterOf: (channel) => ({
              ...channels.adapterOf(channel),
              showTyping: Effect.fnUntraced(function* recordSignal() {
                signalledAt.push((yield* Clock.currentTimeMillis) - startedAt);
              }),
            }),
          })
        ),
        Effect.forkChild
      );
      yield* Effect.promise(() =>
        vi.waitFor(() => expect(fakeModel.doGenerateCalls).toHaveLength(1))
      );
      yield* TestClock.adjust(typingRepeatMillis);
      releaseModel();
      yield* Fiber.join(running);
      yield* TestClock.adjust(5 * typingRepeatMillis);
    });
    await runInDurableObject(
      await personalAgentFor(env.PERSONAL_AGENT, ownerId),
      (instance) =>
        instance.runtime.runPromise(
          turn.pipe(
            Effect.provide(
              Layer.merge(fakeTurnServicesOf(ownerId), TestClock.layer())
            )
          )
        )
    );

    expect(signalledAt).toEqual([0, typingRepeatMillis]);
    expect(fakeTelegram.sent).toHaveLength(1);
  });
});
