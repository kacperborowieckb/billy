import { Clock, Effect } from "effect";

const pollMillis = 50;

export const waitUntilQuiet = Effect.fnUntraced(function* waitUntilQuiet({
  count,
  quietMillis,
  limitMillis,
}: {
  readonly count: () => number;
  readonly quietMillis: number;
  readonly limitMillis: number;
}) {
  const startedAt = yield* Clock.currentTimeMillis;
  let seen = count();
  let changedAt = startedAt;
  for (;;) {
    yield* Effect.sleep(pollMillis);
    const now = yield* Clock.currentTimeMillis;
    if (count() !== seen) {
      seen = count();
      changedAt = now;
    }
    const quiet = now - changedAt >= quietMillis;
    if (quiet || now - startedAt >= limitMillis) {
      return quiet;
    }
  }
});

export const waitUntilCountExceeds = Effect.fnUntraced(
  function* waitUntilCountExceeds({
    count,
    above,
    limitMillis,
  }: {
    readonly count: () => number;
    readonly above: number;
    readonly limitMillis: number;
  }) {
    const startedAt = yield* Clock.currentTimeMillis;
    while (count() <= above) {
      yield* Effect.sleep(pollMillis);
      if ((yield* Clock.currentTimeMillis) - startedAt >= limitMillis) {
        return false;
      }
    }
    return true;
  }
);
