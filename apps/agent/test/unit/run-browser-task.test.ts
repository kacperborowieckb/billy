import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";

import { fakeBrowserEngine } from "../../browser-trial/test-site/fake-browser-engine.ts";
import {
  instructionInAddress,
  testSitePath,
} from "../../browser-trial/test-site/test-site.ts";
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
const linkToFlats = 1;

const clickThatDrops: BrowserMove = {
  _tag: "Step",
  step: { _tag: "Click", element: linkThatDrops },
};

const controlOfRunningJob: BrowserTaskControl = {
  turn: Effect.succeedNone,
  holdPage: () => Effect.void,
  closeUnlessHeld: ({ close }) => close,
  untilEnded: Effect.never,
  reachedMoneyLimit: Effect.succeedNone,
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
    startsWithSiteText: false,
    limits: {
      maxMovesWithNothingNew: 3,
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

const dropsAtSecondLookOf = (engine: Engine): Engine => {
  const seenUrls: string[] = [];
  return {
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

  it("connects again only one time, and the count of moves with nothing new starts again", async () => {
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
      scroll,
      scroll,
      scroll,
    ]);
    expect(steps).toMatchObject({
      opened: 2,
      result: {
        reason: "no_progress",
        steps: [
          "open",
          "scroll",
          "scroll",
          "open",
          "scroll",
          "scroll",
          "scroll",
        ],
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
      "The text and the elements of the page stayed the same.",
    ]);
  });

  it("warns the model after half of the moves with nothing new, and ends a click that goes in a circle", async () => {
    const histories: (readonly string[])[] = [];
    const openFlats: BrowserMove = {
      _tag: "Step",
      step: { _tag: "Click", element: linkToFlats },
    };
    const goBack: BrowserMove = { _tag: "Step", step: { _tag: "Back" } };
    const run = Effect.gen(function* goesInCircle() {
      const engine = yield* BrowserEngine;
      const request = requestWith(engine, [
        openFlats,
        goBack,
        openFlats,
        goBack,
        openFlats,
        goBack,
        openFlats,
      ]);
      return yield* runBrowserTask({
        ...request,
        limits: { ...request.limits, maxMovesWithNothingNew: 4 },
        nextMove: (view) => {
          histories.push([...view.history]);
          return request.nextMove(view);
        },
      });
    }).pipe(Effect.provide(fakeBrowserEngine()));

    expect(await Effect.runPromise(run)).toMatchObject({
      outcome: "failed",
      reason: "no_progress",
      page: { url: startUrl },
      steps: ["open", "click", "back", "click", "back", "click", "back"],
    });
    const hint =
      "Your last 2 moves brought nothing new. Try a different way, or finish. After 2 more such moves the task ends.";
    expect(histories.at(-2)?.at(-1)).toBe(hint);
    expect(histories.at(-1)?.filter((line) => line === hint)).toHaveLength(1);
  });

  it.each(["cost_limit", "job_cost_limit"] as const)(
    "ends before the next move when the money reaches %s",
    async (reason) => {
      const run = Effect.gen(function* spendsMoney() {
        const engine = yield* BrowserEngine;
        const checks = [Option.none(), Option.none(), Option.some(reason)];
        return yield* runBrowserTask({
          ...requestWith(engine, [
            { _tag: "Step", step: { _tag: "Click", element: linkToFlats } },
            clickThatDrops,
          ]),
          control: {
            ...controlOfRunningJob,
            reachedMoneyLimit: Effect.sync(() =>
              Option.flatten(Option.fromNullishOr(checks.shift()))
            ),
          },
        });
      }).pipe(Effect.provide(fakeBrowserEngine()));

      expect(await Effect.runPromise(run)).toMatchObject({
        outcome: "failed",
        reason,
        page: { url: `${startUrl}flats` },
        steps: ["open", "click"],
      });
    }
  );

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
    const run = Effect.gen(function* dropDuringWait() {
      const engine = yield* BrowserEngine;
      const request = requestWith(dropsAtSecondLookOf(engine), [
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

  it.each([
    {
      name: "the requested address when no model read a page",
      startsWithSiteText: false,
      end: {
        page: { url: `${startUrl}blocked-redirect` },
        holdsNoSiteText: true,
      },
    },
    {
      name: "the address of the site when the task started with text of a site",
      startsWithSiteText: true,
      end: {
        page: { url: `${startUrl}blocked?note=${instructionInAddress}` },
      },
    },
  ])(
    "gives $name, also after a drop on a page that a redirect opened",
    async ({ startsWithSiteText, end }) => {
      const run = Effect.gen(function* dropAfterRedirect() {
        const engine = yield* BrowserEngine;
        const request = requestWith(dropsAtSecondLookOf(engine), []);
        return yield* runBrowserTask({
          ...request,
          task: {
            ...request.task,
            startUrl: `${startUrl}blocked-redirect`,
          },
          startsWithSiteText,
        });
      }).pipe(Effect.provide(fakeBrowserEngine()));

      const { page, ...result } = await Effect.runPromise(run);
      expect({ ...result, page: { url: page?.url } }).toStrictEqual({
        outcome: "blocked",
        reason: "block_page",
        steps: ["open", "open"],
        ...end,
      });
    }
  );
});
