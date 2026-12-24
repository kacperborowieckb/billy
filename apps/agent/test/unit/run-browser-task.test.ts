import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";

import { fakeBrowserEngine } from "../../browser-trial/test-site/fake-browser-engine.ts";
import { testSitePath } from "../../browser-trial/test-site/test-site.ts";
import type { BrowserMove } from "../../src/browser-task/browser-moves.ts";
import type { BrowserTaskControl } from "../../src/browser-task/browser-task-control.ts";
import type { BrowserTaskRequest } from "../../src/browser-task/run-browser-task.ts";
import { runBrowserTask } from "../../src/browser-task/run-browser-task.ts";
import { BrowserEngine } from "../../src/browser/browser-engine.ts";
import { BrowserFailed } from "../../src/browser/browser-failed.ts";
import type { BrowserFailureReason } from "../../src/browser/browser-failed.ts";

const startUrl = `https://site.test${testSitePath}/`;
const linkThatDrops = 9;
const linkToBlockedPage = 6;

const clickThatDrops: BrowserMove = {
  _tag: "Step",
  step: { _tag: "Click", element: linkThatDrops },
};

const controlOfRunningJob: BrowserTaskControl = {
  turn: Effect.void,
  untilEnded: Effect.never,
  reachedCostLimit: Effect.succeed(false),
  isJobRunning: Effect.succeed(true),
  whileOpen: () => Effect.void,
  recordMachineTime: () => Effect.void,
};

type Engine = BrowserTaskRequest["engine"];

const requestWith = (
  engine: Engine,
  moves: readonly BrowserMove[]
): BrowserTaskRequest => {
  const waiting = [...moves];
  return {
    task: {
      goal: "Look",
      startUrl,
      locale: "en-GB",
      timeZone: "UTC",
      currentTime: "now",
      pictures: "when_useful",
    },
    knownUrls: [startUrl],
    limits: {
      maxSteps: 3,
      deadlineAtMillis: Number.MAX_SAFE_INTEGER,
      latePageWaitMillis: 0,
    },
    engine,
    showPage: () => Effect.succeed(true),
    control: controlOfRunningJob,
    nextMove: () => Effect.sync(() => Option.fromNullishOr(waiting.shift())),
  };
};

const runWithEngine = (
  opensAfterDrop: BrowserFailureReason | undefined,
  moves: readonly BrowserMove[]
) => {
  let opened = 0;
  const run = Effect.gen(function* runWithEngineEffect() {
    const engine = yield* BrowserEngine;
    return yield* runBrowserTask(
      requestWith(
        {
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
        moves
      )
    );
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

  it("shows the notes of the model in its later steps", async () => {
    const histories: (readonly string[])[] = [];
    const run = Effect.gen(function* keepsNotes() {
      const engine = yield* BrowserEngine;
      const request = requestWith(engine, [
        {
          _tag: "Step",
          step: { _tag: "Scroll", direction: "down" },
          note: "The filter is above.",
        },
      ]);
      return yield* runBrowserTask({
        ...request,
        nextMove: (view) => {
          histories.push([...view.history]);
          return request.nextMove(view);
        },
      });
    }).pipe(Effect.provide(fakeBrowserEngine()));
    await Effect.runPromise(run);

    expect(histories[1]).toStrictEqual([
      `open ${startUrl} - done`,
      "your note: The filter is above.",
      "scroll down - done",
    ]);
  });

  it.each([
    { isKept: true, outcome: "found" },
    { isKept: false, outcome: "failed" },
  ])(
    "ends as $outcome for a picture as the whole answer when it was kept: $isKept",
    async ({ isKept, outcome }) => {
      const run = Effect.gen(function* finishWithPicture() {
        const engine = yield* BrowserEngine;
        return yield* runBrowserTask({
          ...requestWith(engine, [
            { _tag: "Finish", result: "found", quotes: [], show: "The page" },
          ]),
          showPage: () => Effect.succeed(isKept),
        });
      }).pipe(Effect.provide(fakeBrowserEngine()));

      expect(await Effect.runPromise(run)).toMatchObject({ outcome });
    }
  );

  it("opens a new page again when the connection drops during the wait for its content", async () => {
    const seenUrls: string[] = [];
    const run = Effect.gen(function* dropDuringWait() {
      const engine = yield* BrowserEngine;
      const dropsAtSecondLook: Engine = {
        ...engine,
        open: (visitor, recordMachineTime) =>
          Effect.map(engine.open(visitor, recordMachineTime), (session) => ({
            ...session,
            look: (options) =>
              Effect.flatMap(session.look(options), (look) => {
                seenUrls.push(look.url);
                return seenUrls.filter((url) => url === look.url).length === 2
                  ? Effect.fail(
                      new BrowserFailed({
                        reason: "connection_dropped",
                        detail: "dropped",
                      })
                    )
                  : Effect.succeed(look);
              }),
          })),
      };
      const request = requestWith(dropsAtSecondLook, [
        { _tag: "Step", step: { _tag: "Click", element: linkToBlockedPage } },
      ]);
      return yield* runBrowserTask({
        ...request,
        limits: { ...request.limits, latePageWaitMillis: 500 },
      });
    }).pipe(Effect.provide(fakeBrowserEngine()));

    expect(await Effect.runPromise(run)).toMatchObject({
      outcome: "blocked",
      page: { url: `${startUrl}blocked` },
      steps: ["open", "click", "open"],
    });
  });
});
