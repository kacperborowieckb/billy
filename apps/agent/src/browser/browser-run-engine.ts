import { Clock, Effect, Layer, Schema } from "effect";

import { defaultBehaviorConfig } from "../behavior/behavior-config.ts";
import { BrowserEngine } from "./browser-engine.ts";
import type { BrowserEngineFacts, BrowserVisitor } from "./browser-engine.ts";
import {
  BrowserFailed,
  browserFailedOf,
  browserFailureReasons,
} from "./browser-failed.ts";
import { browserSessionOf } from "./browser-session-rpc.ts";
import { BrowserTabSession } from "./browser-tab-session.ts";
import { BrowserTab } from "./browser-tab.ts";
import { CdpConnection } from "./cdp-connection.ts";
import { devtoolsSocketOf } from "./devtools-socket.ts";
import type { ExcludedSites } from "./excluded-sites.ts";

export type BrowserRunBinding = Pick<BrowserRun, "fetch">;

const devtoolsUrl = "https://localhost/v1/devtools/browser";
const keepAliveMillis = 10 * 60 * 1000;
const rateLimitedStatus = 429;

const AcquiredSchema = Schema.Struct({ sessionId: Schema.String });

const facts: BrowserEngineFacts = {
  name: "browser-run",
  hourCostUsd: defaultBehaviorConfig.browserRunHourCostUsd,
  signsRequests: true,
  canStopSending: false,
  failureReasons: browserFailureReasons,
};

const acquireSession = async (browser: BrowserRunBinding) => {
  const response = await browser.fetch(
    `${devtoolsUrl}?keep_alive=${keepAliveMillis}`,
    { method: "POST" }
  );
  if (!response.ok) {
    throw new BrowserFailed({
      reason:
        response.status === rateLimitedStatus
          ? "rate_limited"
          : "engine_unavailable",
      detail: `Browser Run gave no browser: status ${response.status}`,
    });
  }
  return Schema.decodeUnknownSync(AcquiredSchema)(await response.json())
    .sessionId;
};

const releaseSession = async (
  browser: BrowserRunBinding,
  sessionId: string
) => {
  const response = await browser.fetch(`${devtoolsUrl}/${sessionId}`, {
    method: "DELETE",
  });
  await response.body?.cancel();
};

const openTab = async (
  connection: CdpConnection,
  visitor: BrowserVisitor,
  excludedSites: ExcludedSites
) => {
  const tab = await BrowserTab.open(connection, {
    excludedSites,
    canStopSending: false,
  });
  await tab.present(visitor);
  return browserSessionOf(new BrowserTabSession(tab));
};

const connect = async (browser: BrowserRunBinding, sessionId: string) =>
  new CdpConnection(
    devtoolsSocketOf(
      await browser.fetch(`${devtoolsUrl}/${sessionId}`, {
        headers: { Upgrade: "websocket" },
      })
    )
  );

const attempt = <Value>(work: () => Promise<Value>) =>
  Effect.tryPromise({
    try: work,
    catch: (error) => browserFailedOf(error, "engine_unavailable"),
  });

export const browserRunEngine = (
  browser: BrowserRunBinding,
  excludedSites: ExcludedSites
) =>
  Layer.succeed(BrowserEngine, {
    facts,
    excludedSites,
    maySendForms: facts.canStopSending,
    open: (visitor, recordMachineTime) =>
      Effect.gen(function* openBrowserRun() {
        const { sessionId } = yield* Effect.acquireRelease(
          Effect.all({
            sessionId: attempt(() => acquireSession(browser)),
            startedAt: Clock.currentTimeMillis,
          }),
          (acquired) =>
            attempt(() => releaseSession(browser, acquired.sessionId)).pipe(
              Effect.ignoreCause,
              Effect.andThen(Clock.currentTimeMillis),
              Effect.flatMap((endedAt) =>
                recordMachineTime(endedAt - acquired.startedAt)
              )
            )
        );
        const connection = yield* Effect.acquireRelease(
          attempt(() => connect(browser, sessionId)),
          (opened) => Effect.sync(() => opened.close())
        );
        return yield* attempt(() =>
          openTab(connection, visitor, excludedSites)
        );
      }),
  });
