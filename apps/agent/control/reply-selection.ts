import { Duration, Effect, Option } from "effect";

import type { FakeTelegramMessage } from "./local-fakes.ts";

export interface ReplySelection {
  readonly replyParts: readonly FakeTelegramMessage[];
  readonly unprompted: readonly FakeTelegramMessage[];
}

export type TakeTelegramMessage = (
  timeout: Duration.Input
) => Effect.Effect<Option.Option<FakeTelegramMessage>>;

export const selectReplyTo = Effect.fnUntraced(function* selectReplyTo({
  inputMessageId,
  take,
  firstReplyTimeout,
  nextPartTimeout,
  answeredWithoutText = Effect.succeed(false),
  replyTurnCalledModel = Effect.succeed(true),
}: {
  readonly inputMessageId: number;
  readonly take: TakeTelegramMessage;
  readonly firstReplyTimeout: Duration.Input;
  readonly nextPartTimeout: Duration.Input;
  readonly answeredWithoutText?: Effect.Effect<boolean>;
  readonly replyTurnCalledModel?: Effect.Effect<boolean>;
}) {
  const quotedParts: FakeTelegramMessage[] = [];
  const unquotedParts: FakeTelegramMessage[] = [];
  const unprompted: FakeTelegramMessage[] = [];
  const selection = (): ReplySelection =>
    quotedParts.length > 0
      ? {
          replyParts: quotedParts,
          unprompted: [...unquotedParts, ...unprompted],
        }
      : { replyParts: unquotedParts, unprompted };
  const firstReplyMillis = Duration.toMillis(firstReplyTimeout);
  const chunkMillis = Duration.toMillis(nextPartTimeout);
  let waitedMillis = 0;
  for (;;) {
    const waitingForFirst =
      quotedParts.length === 0 && unquotedParts.length === 0;
    const answeredBefore = waitingForFirst && (yield* answeredWithoutText);
    const timeout = waitingForFirst
      ? Math.min(chunkMillis, firstReplyMillis - waitedMillis)
      : chunkMillis;
    const next = yield* take(Duration.millis(timeout));
    if (Option.isNone(next)) {
      waitedMillis += timeout;
      if (
        waitingForFirst &&
        !answeredBefore &&
        waitedMillis < firstReplyMillis
      ) {
        continue;
      }
      return selection();
    }
    const { replyToMessageId } = next.value;
    if (replyToMessageId === inputMessageId) {
      quotedParts.push(next.value);
    } else if (
      replyToMessageId === undefined &&
      quotedParts.length === 0 &&
      (yield* replyTurnCalledModel) &&
      !(yield* answeredWithoutText)
    ) {
      unquotedParts.push(next.value);
    } else {
      unprompted.push(next.value);
    }
  }
});
