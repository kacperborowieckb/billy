import { Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { describe, expect, it } from "vitest";

import { BrowserTaskQueue } from "../../src/browser-task/browser-task-queue.ts";
import type {
  PageToHold,
  StayAwake,
} from "../../src/browser-task/browser-task-queue.ts";
import { noHeldPage } from "../../src/browser-task/held-page.ts";
import type { IsWantedPage } from "../../src/browser-task/held-page.ts";
import type { OpenPage } from "../../src/browser/open-page.ts";
import type { PreparedForm } from "../../src/prepared-form/prepared-form.ts";

const holdMillis = 900_000;

const isOfJob: IsWantedPage = ({ jobId }) => jobId === "job";

const pageOfJob = () => {
  const seen = { closes: 0, isJobRunning: true };
  const page = {
    close: Effect.sync(() => {
      seen.closes += 1;
    }),
    beforeClose: () => Effect.void,
  } as unknown as OpenPage;
  const entry: PageToHold = {
    jobId: "job",
    page,
    shows: {
      _tag: "PreparedForm",
      form: {} as PreparedForm,
      pathOnAddress: [],
      stoppedSend: undefined,
    },
    holdMillis,
    isJobRunning: Effect.sync(() => seen.isJobRunning),
  };
  return { seen, entry };
};

const alwaysAwake: StayAwake = () => Promise.resolve(() => null);

const run = (
  work: Effect.Effect<unknown, never, BrowserTaskQueue>,
  stayAwake = alwaysAwake
) =>
  Effect.runPromise(
    work.pipe(
      Effect.provide(
        Layer.mergeAll(BrowserTaskQueue.layer(stayAwake), TestClock.layer())
      )
    )
  );

const heldInQueue = Effect.fnUntraced(function* heldInQueue(entry: PageToHold) {
  const queue = yield* BrowserTaskQueue;
  yield* Effect.scoped(
    Effect.andThen(queue.turn(noHeldPage), queue.hold(entry))
  );
  yield* TestClock.adjust("2 seconds");
  return queue;
});

describe("The page that the queue holds", () => {
  it("stays open until the hold time is over", () => {
    const { seen, entry } = pageOfJob();
    return run(
      Effect.gen(function* holdTime() {
        yield* heldInQueue(entry);
        yield* TestClock.adjust(holdMillis - 10_000);
        expect(seen.closes).toBe(0);
        yield* TestClock.adjust("10 seconds");
        expect(seen.closes).toBe(1);
      })
    );
  });

  it("keeps the Personal Agent awake only while it is open", () => {
    const { seen, entry } = pageOfJob();
    const closesAtSleep: number[] = [];
    let wakes = 0;
    return run(
      Effect.gen(function* awake() {
        yield* heldInQueue(entry);
        yield* TestClock.adjust(holdMillis - 10_000);
        expect({ wakes, closesAtSleep }).toEqual({
          wakes: 1,
          closesAtSleep: [],
        });
        yield* TestClock.adjust("10 seconds");
        expect(closesAtSleep).toEqual([1]);
      }),
      () => {
        wakes += 1;
        return Promise.resolve(() => {
          closesAtSleep.push(seen.closes);
        });
      }
    );
  });

  it("closes in time also when the Personal Agent cannot stay awake", () => {
    const { seen, entry } = pageOfJob();
    return run(
      Effect.gen(function* notAwake() {
        yield* heldInQueue(entry);
        expect(seen.closes).toBe(0);
        yield* TestClock.adjust(holdMillis);
        expect(seen.closes).toBe(1);
      }),
      () => Promise.reject(new Error("no alarm"))
    );
  });

  it("closes when its job ends", () => {
    const { seen, entry } = pageOfJob();
    return run(
      Effect.gen(function* jobEnds() {
        yield* heldInQueue(entry);
        expect(seen.closes).toBe(0);
        seen.isJobRunning = false;
        yield* TestClock.adjust("2 seconds");
        expect(seen.closes).toBe(1);
      })
    );
  });

  it("says why a page closed, and nothing when a wanted turn takes it", () => {
    const { seen, entry } = pageOfJob();
    const closes: string[] = [];
    const told: PageToHold = {
      ...entry,
      whenClosed: (why) =>
        Effect.sync(() => {
          closes.push(why);
        }),
    };
    return run(
      Effect.gen(function* tellsWhy() {
        const queue = yield* heldInQueue(told);
        yield* TestClock.adjust(holdMillis);
        expect(closes).toEqual(["hold_ended"]);
        yield* heldInQueue(told);
        yield* Effect.scoped(queue.turn(isOfJob));
        yield* TestClock.adjust(holdMillis);
        expect(closes).toEqual(["hold_ended"]);
        yield* heldInQueue(told);
        yield* Effect.scoped(queue.turn(noHeldPage));
        yield* TestClock.adjust("2 seconds");
        expect(closes).toEqual(["hold_ended", "closed"]);
        yield* heldInQueue(told);
        seen.isJobRunning = false;
        yield* TestClock.adjust("2 seconds");
        expect(closes).toEqual(["hold_ended", "closed", "closed"]);
      })
    );
  });

  it("closes when the job cannot be read", () => {
    const { seen, entry } = pageOfJob();
    return run(
      Effect.gen(function* jobIsLost() {
        yield* heldInQueue({ ...entry, isJobRunning: Effect.die("lost") });
        expect(seen.closes).toBe(1);
      })
    );
  });

  it("closes before a turn that does not want it starts", () => {
    const { seen, entry } = pageOfJob();
    return run(
      Effect.gen(function* otherTask() {
        const queue = yield* heldInQueue(entry);
        yield* Effect.scoped(
          Effect.gen(function* otherTurn() {
            expect(Option.isNone(yield* queue.turn(noHeldPage))).toBe(true);
            expect(seen.closes).toBe(1);
          })
        );
      })
    );
  });

  it("goes to the turn that wants it, and closes after it", () => {
    const { seen, entry } = pageOfJob();
    return run(
      Effect.gen(function* wantedTurn() {
        const queue = yield* heldInQueue(entry);
        yield* Effect.scoped(
          Effect.gen(function* takesPage() {
            const held = yield* queue.turn(isOfJob);
            expect(Option.getOrUndefined(held)?.page).toBe(entry.page);
            yield* TestClock.adjust(holdMillis);
            expect(seen.closes).toBe(0);
          })
        );
        expect(seen.closes).toBe(1);
      })
    );
  });

  it("gets a full hold time again when the turn that took it holds it again", () => {
    const { seen, entry } = pageOfJob();
    return run(
      Effect.gen(function* heldAgain() {
        const queue = yield* heldInQueue(entry);
        yield* TestClock.adjust(holdMillis - 10_000);
        yield* Effect.scoped(
          Effect.andThen(queue.turn(isOfJob), queue.hold({ ...entry }))
        );
        yield* TestClock.adjust(holdMillis - 10_000);
        expect(seen.closes).toBe(0);
        yield* TestClock.adjust("10 seconds");
        expect(seen.closes).toBe(1);
      })
    );
  });

  it("closes at a Forget, and a task that the Forget ended cannot hold its page", () => {
    const { seen, entry } = pageOfJob();
    return run(
      Effect.gen(function* forget() {
        const queue = yield* heldInQueue(entry);
        yield* queue.endEveryTask;
        expect(seen.closes).toBe(1);
        yield* Effect.scoped(
          Effect.gen(function* endedTurn() {
            yield* queue.turn(noHeldPage);
            yield* queue.endEveryTask;
            yield* queue.hold(entry);
            yield* queue.closeUnlessHeld(entry.page);
          })
        );
        expect(seen.closes).toBe(2);
      })
    );
  });
});
