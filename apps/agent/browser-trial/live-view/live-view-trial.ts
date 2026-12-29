import type { LiveView, WatchLiveViewRequest } from "@repo/contracts/live-view";
import { DurableObject } from "cloudflare:workers";
import { Clock, Effect, Layer, ManagedRuntime, Option } from "effect";

import { BrowserTaskQueue } from "../../src/browser-task/browser-task-queue.ts";
import { browserEngineNameOf } from "../../src/browser/browser-engine-name.ts";
import { BrowserEngine } from "../../src/browser/browser-engine.ts";
import type { BrowserStep } from "../../src/browser/browser-step.ts";
import { liveBrowserEngine } from "../../src/browser/live-browser-engine.ts";
import type { BrowserEngineBindings } from "../../src/browser/live-browser-engine.ts";
import { openPage } from "../../src/browser/open-page.ts";
import { hex } from "../../src/edge/telegram-login.ts";
import { pictureInView } from "../../src/live-view/watched-job.ts";
import { OwnerIdSchema } from "../../src/owner-id.ts";
import { motionPagePath } from "./live-trial-contract.ts";
import type {
  LiveTrialAnswer,
  LiveTrialRequest,
} from "./live-trial-contract.ts";

export interface LiveTrialEnv extends BrowserEngineBindings {
  readonly BROWSER_ENGINE: string;
}

interface TrialStep {
  readonly doing: string;
  readonly step: BrowserStep;
  readonly thinkMillis: number;
}

const thinkMillis = 1500;
const motionMillis = 10_000;

const scroll: TrialStep = {
  doing: "scrolling down",
  step: { _tag: "Scroll", direction: "down" },
  thinkMillis,
};

const opening = (url: string, millis = thinkMillis): TrialStep => ({
  doing: "opening a page",
  step: { _tag: "Open", url },
  thinkMillis: millis,
});

const stepsOn = (origin: string): readonly TrialStep[] => [
  opening("https://en.wikipedia.org/wiki/Table_tennis"),
  scroll,
  scroll,
  opening("https://www.gov.uk/browse/driving"),
  scroll,
  { doing: "going back", step: { _tag: "Back" }, thinkMillis },
  opening(`${origin}${motionPagePath}`, motionMillis),
];

const digestOf = (text: string) =>
  Effect.promise(async () =>
    hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))
  );

const runSteps = Effect.fnUntraced(function* runSteps({
  jobId,
  origin,
}: LiveTrialRequest) {
  const engine = yield* BrowserEngine;
  const queue = yield* BrowserTaskQueue;
  const askedAt = yield* Clock.currentTimeMillis;
  const page = yield* openPage(engine, {
    visitor: { locale: "en-GB", timeZone: "UTC" },
    recordMachineTime: () => Effect.void,
    endOfUse: ({ close }) => close,
  });
  const openedAfterMillis = (yield* Clock.currentTimeMillis) - askedAt;
  let doing = "opening a page";
  yield* queue.whileOpen({ jobId, page, doing: () => doing });
  const steps: LiveTrialAnswer["steps"][number][] = [];
  for (const { doing: now, step, thinkMillis: wait } of stepsOn(origin)) {
    doing = now;
    const startedAtMillis = yield* Clock.currentTimeMillis;
    yield* page.session.run(step);
    doing = "reading the page";
    const look = yield* page.session.look({ screenshot: true });
    const endedAtMillis = yield* Clock.currentTimeMillis;
    steps.push({
      doing: now,
      startedAtMillis,
      endedAtMillis,
      title: look.title,
      elements: look.elements.length,
      textDigest: (yield* digestOf(look.text)).slice(0, 12),
    });
    yield* Effect.sleep(wait);
  }
  return {
    engine: engine.facts.name,
    openedAfterMillis,
    steps,
  } satisfies LiveTrialAnswer;
}, Effect.scoped);

const watchPage = Effect.fnUntraced(function* watchPage({
  jobId,
  seenPictureId,
}: WatchLiveViewRequest): Effect.fn.Return<LiveView, never, BrowserTaskQueue> {
  const browser = yield* (yield* BrowserTaskQueue).liveBrowser;
  return Option.isSome(browser) && browser.value.jobId === jobId
    ? {
        _tag: "Live",
        hasSendStarted: false,
        ...(yield* pictureInView(browser.value, seenPictureId)),
      }
    : { _tag: "NoBrowser", text: "No page is open.", hasSendStarted: false };
});

export class LiveViewTrial extends DurableObject<LiveTrialEnv> {
  private readonly runtime = ManagedRuntime.make(
    Layer.mergeAll(
      BrowserTaskQueue.layer(() => Promise.resolve(() => null)),
      liveBrowserEngine(
        {
          engine: browserEngineNameOf(this.env.BROWSER_ENGINE),
          excludedSites: [],
          formSends: "off",
        },
        this.env,
        OwnerIdSchema.make("live-trial-owner")
      )
    )
  );

  run(request: LiveTrialRequest): Promise<LiveTrialAnswer> {
    return this.runtime.runPromise(runSteps(request));
  }

  watch(request: WatchLiveViewRequest): Promise<LiveView> {
    return this.runtime.runPromise(watchPage(request));
  }
}
