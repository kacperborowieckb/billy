import { Clock, Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect, it } from "vitest";

import { Channel } from "../src/channels/channel.ts";
import type { Delivery } from "../src/channels/channel.ts";
import { TypingNotShown } from "../src/channels/typing-not-shown.ts";
import { whileAcknowledging } from "../src/personal-agent/acknowledge.ts";
import { Redactor } from "../src/tracing/redactor.ts";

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
