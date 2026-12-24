import { Clock, Data, Effect, Fiber, Schedule } from "effect";
import type { Scope } from "effect";

import type { RecordMachineTime } from "../browser/browser-engine.ts";
import type { OpenBrowser } from "./browser-task-queue.ts";
import type { BrowserTaskFailureReason } from "./browser-task-result.ts";

export interface BrowserTaskControl {
  readonly turn: Effect.Effect<void, never, Scope.Scope>;
  readonly untilEnded: Effect.Effect<void>;
  readonly reachedCostLimit: Effect.Effect<boolean>;
  readonly isJobRunning: Effect.Effect<boolean>;
  readonly recordMachineTime: RecordMachineTime;
  readonly whileOpen: (
    browser: OpenBrowser
  ) => Effect.Effect<void, never, Scope.Scope>;
}

export class BrowserTaskNotStarted extends Data.TaggedError(
  "BrowserTaskNotStarted"
)<{
  readonly reason: Extract<
    BrowserTaskFailureReason,
    "cost_limit" | "time_limit"
  >;
}> {}

const stopCheckInterval = "1 second";

export const beforeDeadline = Effect.fnUntraced(function* beforeDeadline<
  Value,
  Failure,
  Services,
>(work: Effect.Effect<Value, Failure, Services>, deadlineAtMillis: number) {
  const millisLeft = deadlineAtMillis - (yield* Clock.currentTimeMillis);
  return yield* Effect.timeoutOrElse(work, {
    duration: `${Math.max(0, millisLeft)} millis`,
    orElse: () =>
      Effect.fail(new BrowserTaskNotStarted({ reason: "time_limit" })),
  });
});

export const taskTurn = Effect.fnUntraced(function* taskTurn(
  { turn, reachedCostLimit }: BrowserTaskControl,
  deadlineAtMillis: number
) {
  yield* beforeDeadline(turn, deadlineAtMillis);
  if (yield* reachedCostLimit) {
    return yield* new BrowserTaskNotStarted({ reason: "cost_limit" });
  }
});

export const untilStopped = ({
  isJobRunning,
  untilEnded,
}: BrowserTaskControl) =>
  isJobRunning.pipe(
    Effect.repeat({
      schedule: Schedule.spaced(stopCheckInterval),
      while: (running) => running,
    }),
    Effect.asVoid,
    Effect.raceFirst(untilEnded)
  );

const finishedOnceStarted = <Value, Failure, Services>(
  work: Effect.Effect<Value, Failure, Services>
) =>
  Effect.flatMap(Effect.forkDetach(work), (running) =>
    Fiber.join(running).pipe(Effect.onInterrupt(() => Fiber.await(running)))
  );

export const moveOfRunningJob = <Move>(
  nextMove: Effect.Effect<Move, BrowserTaskFailureReason>,
  { isJobRunning }: BrowserTaskControl
) =>
  finishedOnceStarted(nextMove).pipe(
    Effect.flatMap((move) =>
      Effect.flatMap(isJobRunning, (running) =>
        running ? Effect.succeed(move) : Effect.fail("stopped" as const)
      )
    )
  );
