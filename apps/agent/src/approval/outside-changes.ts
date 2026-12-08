import { Effect } from "effect";

import { callIdsOf, TurnProgress } from "../personal-agent/turn-progress.ts";

export const outsideChangesOf = Effect.fnUntraced(function* outsideChangesOf(
  eventId: string
) {
  const progress = yield* TurnProgress;
  let changes = yield* progress.outsideChangesFor(eventId);

  const admit = (toolCallId: string) =>
    progress.keepOutsideChange(eventId, toolCallId).pipe(
      Effect.tap((kept) =>
        Effect.sync(() => {
          changes = [...changes, kept];
        })
      ),
      Effect.asVoid
    );

  return {
    admit,
    count: () => changes.length,
    ids: () => callIdsOf(changes),
  };
});
