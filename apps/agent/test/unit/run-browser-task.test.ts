import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";

import { fakeBrowserEngine } from "../../browser-trial/test-site/fake-browser-engine.ts";
import { testSitePath } from "../../browser-trial/test-site/test-site.ts";
import type { BrowserMove } from "../../src/browser-task/browser-moves.ts";
import type { BrowserTaskControl } from "../../src/browser-task/browser-task-control.ts";
import { runBrowserTask } from "../../src/browser-task/run-browser-task.ts";
import { BrowserEngine } from "../../src/browser/browser-engine.ts";
import { BrowserFailed } from "../../src/browser/browser-failed.ts";
import type { BrowserFailureReason } from "../../src/browser/browser-failed.ts";

const startUrl = `https://site.test${testSitePath}/`;
const linkThatDrops = 9;

const clickThatDrops: BrowserMove = {
  _tag: "Step",
  step: { _tag: "Click", element: linkThatDrops },
};

const controlOfRunningJob: BrowserTaskControl = {
  turn: Effect.void,
  untilEnded: Effect.never,
  reachedCostLimit: Effect.succeed(false),
  isJobRunning: Effect.succeed(true),
  recordMachineTime: () => Effect.void,
};

const runWithEngine = (
  opensAfterDrop: BrowserFailureReason | undefined,
  moves: readonly BrowserMove[]
) => {
  let opened = 0;
  const waiting = [...moves];
  const run = Effect.gen(function* runWithEngineEffect() {
    const engine = yield* BrowserEngine;
    return yield* runBrowserTask({
      task: {
        goal: "Look",
        startUrl,
        locale: "en-GB",
        timeZone: "UTC",
        currentTime: "now",
      },
      knownUrls: [startUrl],
      limits: {
        maxSteps: 3,
        deadlineAtMillis: Number.MAX_SAFE_INTEGER,
        latePageWaitMillis: 0,
      },
      engine: {
        ...engine,
        open: (visitor, recordMachineTime) => {
          opened += 1;
          return opened > 1 && opensAfterDrop !== undefined
            ? Effect.fail(
                new BrowserFailed({ reason: opensAfterDrop, detail: "down" })
              )
            : engine.open(visitor, recordMachineTime);
        },
      },
      control: controlOfRunningJob,
      nextMove: () => Effect.sync(() => Option.fromNullishOr(waiting.shift())),
    });
  }).pipe(Effect.provide(fakeBrowserEngine()));
  return Effect.runPromise(Effect.map(run, (result) => ({ result, opened })));
};

describe(runBrowserTask, () => {
  it("fails with the link when no browser opens after a dropped connection", async () => {
    expect(
      await runWithEngine("engine_unavailable", [clickThatDrops])
    ).toStrictEqual({
      opened: 2,
      result: {
        outcome: "failed",
        reason: "engine_unavailable",
        page: { url: startUrl },
        steps: ["open"],
      },
    });
  });

  it("connects again only one time, and the moves before the drop count for the limit", async () => {
    const scroll: BrowserMove = {
      _tag: "Step",
      step: { _tag: "Scroll", direction: "down" },
    };
    const twoDrops = await runWithEngine(undefined, [
      clickThatDrops,
      clickThatDrops,
    ]);
    expect(twoDrops).toMatchObject({
      opened: 2,
      result: { outcome: "failed", reason: "connection_dropped" },
    });

    const steps = await runWithEngine(undefined, [
      scroll,
      scroll,
      clickThatDrops,
      scroll,
    ]);
    expect(steps).toMatchObject({
      opened: 2,
      result: {
        reason: "step_limit",
        steps: ["open", "scroll", "scroll", "open", "scroll"],
      },
    });
  });
});
