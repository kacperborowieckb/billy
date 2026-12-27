import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { waitForLaterReply } from "./later-reply.ts";

const messageOf = (messageId: number, text: string) => ({
  messageId,
  chatId: 424_242,
  replyToMessageId: undefined,
  chatActionsBefore: 0,
  text,
});

describe("waitForLaterReply", () => {
  it("counts a message that came right after the later one as not seen", async () => {
    const ready = messageOf(2, "This is ready.");
    const sent = [
      messageOf(1, "On it."),
      ready,
      messageOf(3, "Send this to booking.test? Time: 18:00"),
    ];

    const later = await Effect.runPromise(
      waitForLaterReply({
        nextMessage: Effect.never,
        unprompted: [ready],
        sentMessages: () => sent,
        replyParts: ["On it."],
        contains: undefined,
      })
    );

    expect(sent.slice(later.seenMessages).map(({ text }) => text)).toEqual([
      "Send this to booking.test? Time: 18:00",
    ]);
  });
});
