import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";

import type { FakeTelegramMessage } from "./local-fakes.ts";
import { selectReplyTo } from "./reply-selection.ts";

const message = (
  text: string,
  replyToMessageId: number | undefined
): FakeTelegramMessage => ({ chatId: 1, text, replyToMessageId });

const selectFrom = (
  arrivals: readonly FakeTelegramMessage[],
  modelCalledFrom = 0,
  answeredWithoutText = false
) => {
  const queue = [...arrivals];
  let taken = 0;
  return Effect.runPromise(
    selectReplyTo({
      inputMessageId: 9,
      take: () =>
        Effect.sync(() => {
          const next = queue.shift();
          taken += next === undefined ? 0 : 1;
          return Option.fromNullishOr(next);
        }),
      firstReplyTimeout: "1 second",
      nextPartTimeout: "1 second",
      replyTurnCalledModel: Effect.sync(() => taken > modelCalledFrom),
      answeredWithoutText: Effect.succeed(answeredWithoutText),
    })
  );
};

describe("selectReplyTo", () => {
  it("keeps a Reminder that arrives before the reply apart from the reply", async () => {
    const selection = await selectFrom([
      message("buy the gift", undefined),
      message("Reminder set", 9),
    ]);

    expect(selection.replyParts.map((part) => part.text)).toEqual([
      "Reminder set",
    ]);
    expect(selection.unprompted.map((part) => part.text)).toEqual([
      "buy the gift",
    ]);
  });

  it("joins the parts of one reply and keeps a Reminder between them apart", async () => {
    const selection = await selectFrom([
      message("part one", 9),
      message("buy the gift", undefined),
      message("part two", 9),
    ]);

    expect(selection.replyParts.map((part) => part.text)).toEqual([
      "part one",
      "part two",
    ]);
    expect(selection.unprompted.map((part) => part.text)).toEqual([
      "buy the gift",
    ]);
  });

  it("does not take a reply to another input as the reply", async () => {
    const selection = await selectFrom([
      message("late answer to input 8", 8),
      message("answer", 9),
    ]);

    expect(selection.replyParts.map((part) => part.text)).toEqual(["answer"]);
    expect(selection.unprompted.map((part) => part.text)).toEqual([
      "late answer to input 8",
    ]);
  });

  it("takes the unquoted messages right after the input as the reply", async () => {
    const selection = await selectFrom([
      message("part one", undefined),
      message("part two", undefined),
    ]);

    expect(selection.replyParts.map((part) => part.text)).toEqual([
      "part one",
      "part two",
    ]);
    expect(selection.unprompted).toEqual([]);
  });

  it("keeps an unquoted Reminder after the quoted reply apart", async () => {
    const selection = await selectFrom([
      message("buy the gift", undefined),
      message("answer", 9),
      message("call mom", undefined),
    ]);

    expect(selection.replyParts.map((part) => part.text)).toEqual(["answer"]);
    expect(selection.unprompted.map((part) => part.text)).toEqual([
      "buy the gift",
      "call mom",
    ]);
  });

  it("keeps an unquoted Reminder that arrives before the model call apart", async () => {
    const selection = await selectFrom(
      [message("buy the gift", undefined), message("answer", undefined)],
      1
    );

    expect(selection.replyParts.map((part) => part.text)).toEqual(["answer"]);
    expect(selection.unprompted.map((part) => part.text)).toEqual([
      "buy the gift",
    ]);
  });

  it("keeps an unquoted Reminder apart after a reaction or silence", async () => {
    const selection = await selectFrom(
      [message("buy the gift", undefined)],
      0,
      true
    );

    expect(selection.replyParts).toEqual([]);
    expect(selection.unprompted.map((part) => part.text)).toEqual([
      "buy the gift",
    ]);
  });
});
