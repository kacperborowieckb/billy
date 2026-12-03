import { Effect, Option } from "effect";

import type { FakeTelegramMessage } from "./local-fakes.ts";
import { replyPartsContain } from "./reply-missing.ts";

const laterMessageTimeout = "100 seconds";

export const waitForLaterReply = Effect.fnUntraced(function* waitForLaterReply({
  nextMessage,
  unprompted,
  replyParts,
  contains,
}: {
  readonly nextMessage: Effect.Effect<FakeTelegramMessage>;
  readonly unprompted: FakeTelegramMessage[];
  readonly replyParts: readonly string[];
  readonly contains: string;
}) {
  const lines: string[] = [];
  let parts = replyParts;
  while (!replyPartsContain(parts, contains)) {
    const queued = Option.fromNullishOr(unprompted.shift());
    const later = Option.isSome(queued)
      ? queued
      : yield* nextMessage.pipe(Effect.timeoutOption(laterMessageTimeout));
    if (Option.isNone(later)) {
      break;
    }
    parts = [later.value.text];
    lines.push(
      `Telegram sendMessage to chat ${later.value.chatId}, no message to reply to: "${later.value.text}"`
    );
  }
  return { replyParts: parts, lines };
});
