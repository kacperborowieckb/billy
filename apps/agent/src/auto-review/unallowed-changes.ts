import { Effect, Fiber } from "effect";

import { callIdsOf, TurnProgress } from "../personal-agent/turn-progress.ts";
import type { UnallowedChange } from "../personal-agent/turn-progress.ts";

export const unallowedChangesOf = Effect.fnUntraced(
  function* unallowedChangesOf(eventId: string) {
    const progress = yield* TurnProgress;
    const scope = yield* Effect.scope;
    let changes: readonly UnallowedChange[] =
      yield* progress.unallowedChangesFor(eventId);
    const reviews: Fiber.Fiber<void>[] = [];

    const keep = (toolCallId: string) =>
      progress.keepUnallowedChange(eventId, toolCallId).pipe(
        Effect.tap((kept) =>
          Effect.sync(() => {
            changes = [...changes, kept];
          })
        )
      );

    const forget = (allowed: UnallowedChange) =>
      progress.forgetUnallowedChange(allowed).pipe(
        Effect.andThen(
          Effect.sync(() => {
            changes = changes.filter(
              ({ sequence }) => sequence !== allowed.sequence
            );
          })
        ),
        Effect.catchCause((cause) =>
          Effect.logError(
            "The allowed change was not recorded, so it keeps its Receipt item",
            cause
          )
        )
      );

    const admit = Effect.fnUntraced(function* admit(
      toolCallId: string,
      allowed?: Effect.Effect<boolean>
    ) {
      const change = yield* keep(toolCallId);
      if (allowed === undefined) {
        return;
      }
      const review = allowed.pipe(
        Effect.flatMap((isAllowed) =>
          isAllowed ? forget(change) : Effect.void
        )
      );
      reviews.push(
        yield* Effect.forkIn(review, scope, { startImmediately: true })
      );
    });

    const settled = Effect.suspend(() => Fiber.awaitAll(reviews)).pipe(
      Effect.asVoid
    );

    return {
      keep,
      admit,
      settled,
      count: () => changes.length,
      ids: settled.pipe(Effect.andThen(Effect.sync(() => callIdsOf(changes)))),
    };
  }
);
