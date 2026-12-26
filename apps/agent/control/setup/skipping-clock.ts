import { setImmediate as nextTurn } from "node:timers/promises";

import type { Clock } from "effect";
import { Duration, Effect } from "effect";

interface Sleeper {
  readonly at: number;
  readonly wake: () => void;
}

const quietTurns = 20;

export const createSkippingClock = (startsAt: number) => {
  let now = startsAt;
  let activity = 0;
  let openWork = 0;
  let isWatching = false;
  const sleepers = new Set<Sleeper>();

  const waitForQuiet = async (seen: number, turns: number): Promise<void> => {
    await nextTurn();
    const isQuiet = openWork === 0 && seen === activity;
    if (!isQuiet || turns < quietTurns) {
      await waitForQuiet(activity, isQuiet ? turns + 1 : 0);
    }
  };

  const wakeNext = () => {
    const [next] = [...sleepers].toSorted((a, b) => a.at - b.at);
    if (next !== undefined) {
      now = Math.max(now, next.at);
      sleepers.delete(next);
      next.wake();
    }
  };

  const wakeInTurn = async (): Promise<void> => {
    await waitForQuiet(activity, 0);
    wakeNext();
    isWatching = sleepers.size > 0;
    if (isWatching) {
      await wakeInTurn();
    }
  };

  const watch = async () => {
    if (!isWatching) {
      isWatching = true;
      await wakeInTurn();
    }
  };

  const sleep = (duration: Duration.Duration) =>
    Effect.callback((resume: (awake: Effect.Effect<void>) => void) => {
      const sleeper = {
        at: now + Duration.toMillis(duration),
        wake: () => {
          resume(Effect.void);
        },
      };
      activity += 1;
      sleepers.add(sleeper);
      void watch();
      return Effect.sync(() => {
        sleepers.delete(sleeper);
      });
    });

  const nanos = () => BigInt(Math.round(now)) * 1_000_000n;

  const clock: Clock.Clock = {
    currentTimeMillisUnsafe: () => now,
    currentTimeMillis: Effect.sync(() => now),
    currentTimeNanosUnsafe: nanos,
    currentTimeNanos: Effect.sync(nanos),
    monotonicTimeNanosUnsafe: nanos,
    monotonicTimeNanos: Effect.sync(nanos),
    sleep,
  };

  return {
    clock,
    whileOpen: async <A>(work: () => Promise<A>) => {
      openWork += 1;
      try {
        return await work();
      } finally {
        openWork -= 1;
        activity += 1;
      }
    },
  };
};
