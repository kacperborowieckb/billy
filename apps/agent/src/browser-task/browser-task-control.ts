import { Clock, Data, Effect, Fiber, Option, Schedule } from "effect";
import type { Scope } from "effect";

import type { RecordMachineTime } from "../browser/browser-engine.ts";
import type { OpenPage } from "../browser/open-page.ts";
import type { OpenBrowser } from "./browser-task-queue.ts";
import type { BrowserTaskFailureReason } from "./browser-task-result.ts";
import type { FormOnPage, HeldPage } from "./held-page.ts";

export type MoneyLimit = Extract<
  BrowserTaskFailureReason,
  "cost_limit" | "job_cost_limit"
>;

export interface BrowserTaskControl {
  readonly turn: Effect.Effect<Option.Option<HeldPage>, never, Scope.Scope>;
  readonly holdPage: (page: OpenPage, shows: FormOnPage) => Effect.Effect<void>;
  readonly closeUnlessHeld: (page: OpenPage) => Effect.Effect<void>;
  readonly untilEnded: Effect.Effect<void>;
  readonly reachedMoneyLimit: Effect.Effect<Option.Option<MoneyLimit>>;
  readonly isJobRunning: Effect.Effect<boolean>;
  readonly recordMachineTime: RecordMachineTime;
  readonly whileOpen: (
    browser: OpenBrowser
  ) => Effect.Effect<void, never, Scope.Scope>;
}

export class BrowserTaskNotStarted extends Data.TaggedError(
  "BrowserTaskNotStarted"
)<{
  readonly reason: MoneyLimit | "time_limit";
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
  { turn, reachedMoneyLimit }: BrowserTaskControl,
  deadlineAtMillis: number
) {
  const held = yield* beforeDeadline(turn, deadlineAtMillis);
  const reached = yield* reachedMoneyLimit;
  if (Option.isSome(reached)) {
    return yield* new BrowserTaskNotStarted({ reason: reached.value });
  }
  return held;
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
