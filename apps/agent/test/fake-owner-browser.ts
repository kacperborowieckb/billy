import { Effect, Layer } from "effect";

import { BookingSite } from "../browser-trial/booking-site/booking-site.ts";
import { fakeBrowserEngine } from "../browser-trial/test-site/fake-browser-engine.ts";
import { defaultBehaviorConfig } from "../src/behavior/behavior-config.ts";
import { BrowserEngine } from "../src/browser/browser-engine.ts";
import type {
  BrowserSession,
  LookOptions,
  NextPicture,
} from "../src/browser/browser-engine.ts";
import { BrowserFailed } from "../src/browser/browser-failed.ts";
import type { BrowserStep } from "../src/browser/browser-step.ts";
import type { ExcludedSites } from "../src/browser/excluded-sites.ts";
import type { SendClick } from "../src/browser/send-click.ts";

interface Hold {
  hasArrived: boolean;
  readonly arrived: PromiseWithResolvers<undefined>;
  readonly released: PromiseWithResolvers<undefined>;
}

const heldStarts: Hold[] = [];

const heldSends: Hold[] = [];

const heldAfterSend: Hold[] = [];

const heldSteps = new Map<BrowserStep["_tag"], Hold>();

let lostSessions = new Set<BrowserSession>();

let openSessions = new Set<BrowserSession>();

const newHold = () => {
  const hold: Hold = {
    hasArrived: false,
    arrived: Promise.withResolvers<undefined>(),
    released: Promise.withResolvers<undefined>(),
  };
  return {
    hold,
    arrived: hold.arrived.promise,
    hasArrived: () => hold.hasArrived,
    release: () => hold.released.resolve(undefined),
  };
};

const passing = (hold: Hold | undefined) =>
  hold === undefined
    ? Effect.void
    : Effect.promise(() => {
        hold.hasArrived = true;
        hold.arrived.resolve(undefined);
        return hold.released.promise;
      });

export const fakeOwnerBrowser = {
  bookingSite: new BookingSite(),
  starts: 0,
  running: 0,
  mostRunning: 0,
  hourCostUsd: 0,
  maySendForms: true,
  pageHoldMillis: defaultBehaviorConfig.browserPageHoldMillis,
  dropsAt: undefined as BrowserStep["_tag"] | undefined,
  holdNextStart: () => {
    const { hold, ...held } = newHold();
    heldStarts.push(hold);
    return held;
  },
  holdNextSend: (when: "before_the_click" | "after_the_click") => {
    const { hold, ...held } = newHold();
    (when === "before_the_click" ? heldSends : heldAfterSend).push(hold);
    return held;
  },
  holdNext: (step: BrowserStep["_tag"]) => {
    const { hold, ...held } = newHold();
    heldSteps.set(step, hold);
    return held;
  },
  loseOpenPages: () => {
    lostSessions = new Set(openSessions);
  },
  reset: () => {
    openSessions = new Set();
    lostSessions = new Set();
    Object.assign(fakeOwnerBrowser, {
      starts: 0,
      running: 0,
      mostRunning: 0,
      hourCostUsd: 0,
      maySendForms: true,
      pageHoldMillis: defaultBehaviorConfig.browserPageHoldMillis,
      dropsAt: undefined,
    });
    fakeOwnerBrowser.bookingSite.reset();
    heldStarts.length = 0;
    heldSends.length = 0;
    heldAfterSend.length = 0;
    heldSteps.clear();
  },
};

const machineRuns = Effect.acquireRelease(
  Effect.sync(() => {
    fakeOwnerBrowser.starts += 1;
    fakeOwnerBrowser.running += 1;
    fakeOwnerBrowser.mostRunning = Math.max(
      fakeOwnerBrowser.mostRunning,
      fakeOwnerBrowser.running
    );
    return openSessions;
  }),
  (sessionsAtStart) =>
    Effect.sync(() => {
      if (sessionsAtStart === openSessions) {
        fakeOwnerBrowser.running -= 1;
      }
    })
);

const dropped = Effect.fail(
  new BrowserFailed({
    reason: "connection_dropped",
    detail: "the fake browser dropped",
  })
);

const whileNotLost = <Value>(
  session: BrowserSession,
  work: Effect.Effect<Value, BrowserFailed>
) => Effect.suspend(() => (lostSessions.has(session) ? dropped : work));

const stepArrives = (step: BrowserStep["_tag"]) =>
  Effect.suspend(() => {
    const hold = heldSteps.get(step);
    heldSteps.delete(step);
    return fakeOwnerBrowser.dropsAt === step ? dropped : passing(hold);
  });

export const fakeOwnerBrowserLayer = (shippedSites: ExcludedSites) =>
  Layer.effect(
    BrowserEngine,
    Effect.map(BrowserEngine, (engine) => ({
      excludedSites: engine.excludedSites,
      get maySendForms() {
        return fakeOwnerBrowser.maySendForms;
      },
      facts: {
        ...engine.facts,
        get hourCostUsd() {
          return fakeOwnerBrowser.hourCostUsd;
        },
      },
      open: Effect.fnUntraced(function* open(
        ...request: Parameters<typeof engine.open>
      ) {
        yield* machineRuns;
        const session = yield* engine.open(...request);
        openSessions.add(session);
        yield* passing(heldStarts.shift());
        return {
          look: (options: LookOptions) =>
            whileNotLost(session, session.look(options)),
          picture: session.picture,
          nextPicture: (next: NextPicture) =>
            whileNotLost(session, session.nextPicture(next)),
          run: (step: BrowserStep) =>
            Effect.andThen(stepArrives(step._tag), session.run(step)),
          holdValues: session.holdValues,
          send: (click: SendClick) =>
            Effect.gen(function* sendEffect() {
              yield* passing(heldSends.shift());
              const report = yield* session.send(click);
              yield* passing(heldAfterSend.shift());
              return report;
            }),
        };
      }),
    }))
  ).pipe(
    Layer.provide(fakeBrowserEngine(shippedSites, fakeOwnerBrowser.bookingSite))
  );
