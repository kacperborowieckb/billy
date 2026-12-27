import { Data, Effect, Option } from "effect";

import type { FakeTelegramMessage } from "./local-fakes.ts";
import { replyPartsContain } from "./reply-missing.ts";

export const laterMessageTimeout = "100 seconds" as const;

export const laterRealModelMessageTimeout = "14 minutes" as const;

type LaterMessageTimeout =
  | typeof laterMessageTimeout
  | typeof laterRealModelMessageTimeout;

export class LaterMessageMissing extends Data.TaggedError(
  "LaterMessageMissing"
)<{
  readonly waited: string;
}> {
  override get message() {
    return `No later message came within ${this.waited}`;
  }
}

export const waitForLaterReply = Effect.fnUntraced(function* waitForLaterReply({
  nextMessage,
  unprompted,
  replyParts,
  contains,
  timeout = laterMessageTimeout,
}: {
  readonly nextMessage: Effect.Effect<FakeTelegramMessage>;
  readonly unprompted: FakeTelegramMessage[];
  readonly replyParts: readonly string[];
  readonly contains: string | undefined;
  readonly timeout?: LaterMessageTimeout;
}) {
  const lines: string[] = [];
  let parts = replyParts;
  const found = () =>
    contains === undefined
      ? lines.length > 0
      : replyPartsContain(parts, contains);
  while (!found()) {
    const queued = Option.fromNullishOr(unprompted.shift());
    const later = Option.isSome(queued)
      ? queued
      : yield* nextMessage.pipe(Effect.timeoutOption(timeout));
    if (Option.isNone(later)) {
      break;
    }
    parts = [later.value.text];
    lines.push(
      `Telegram sendMessage to chat ${later.value.chatId}, no message to reply to: "${later.value.text}"`
    );
  }
  if (contains === undefined && lines.length === 0) {
    return yield* new LaterMessageMissing({ waited: timeout });
  }
  return { replyParts: parts, lines };
});

export const laterReplyWhen = (
  waited: boolean,
  reply: Parameters<typeof waitForLaterReply>[0]
) =>
  waited
    ? waitForLaterReply(reply)
    : Effect.succeed({ replyParts: reply.replyParts, lines: [] });

export const laterMcpCallLines = (
  waited: boolean,
  fakeMcp: { readonly calls: () => readonly string[] } | undefined
) =>
  waited && fakeMcp !== undefined
    ? [
        `Fake MCP server tool calls after the later messages: ${fakeMcp.calls().join(", ")}`,
      ]
    : [];
