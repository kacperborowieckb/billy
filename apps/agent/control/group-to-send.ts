import { Effect, Option } from "effect";

import type { FakeTelegramMessage } from "./local-fakes.ts";
import type { NumberedMessage } from "./message-groups.ts";
import { NoReplyToReplyTo } from "./no-reply-to-reply-to.ts";

const arrivedMessageTimeout = "50 millis";

export const arrivedTelegramMessages = Effect.fnUntraced(
  function* arrivedTelegramMessages(take: Effect.Effect<FakeTelegramMessage>) {
    const arrived: FakeTelegramMessage[] = [];
    for (;;) {
      const next = yield* take.pipe(
        Effect.timeoutOption(arrivedMessageTimeout)
      );
      if (Option.isNone(next)) {
        return arrived;
      }
      arrived.push(next.value);
    }
  }
);

const previousReplyOrFail = (messageId: number | undefined) =>
  messageId === undefined
    ? Effect.fail(
        new NoReplyToReplyTo({
          message:
            "--reply-to-previous-reply needs a text reply to an earlier message. Send an earlier message with --message, without --burst, and let the agent answer it with text.",
        })
      )
    : Effect.succeed(messageId);

export const groupToSend = Effect.fnUntraced(function* groupToSend({
  group,
  repliesToPreviousReply,
  previousReplyMessageId,
}: {
  readonly group: readonly NumberedMessage[];
  readonly repliesToPreviousReply: boolean;
  readonly previousReplyMessageId: number | undefined;
}) {
  return repliesToPreviousReply
    ? withReplyTo(group, yield* previousReplyOrFail(previousReplyMessageId))
    : group;
});

const withReplyTo = (
  group: readonly NumberedMessage[],
  repliesToMessageId: number
) =>
  group.map((sent, index) =>
    index === group.length - 1 ? { ...sent, repliesToMessageId } : sent
  );
