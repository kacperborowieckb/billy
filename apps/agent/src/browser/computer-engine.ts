import { Effect, Layer } from "effect";

import { defaultBehaviorConfig } from "../behavior/behavior-config.ts";
import type { OwnerId } from "../owner-id.ts";
import { BrowserEngine } from "./browser-engine.ts";
import type { BrowserEngineFacts } from "./browser-engine.ts";
import {
  BrowserFailed,
  browserFailedOf,
  browserFailureReasons,
} from "./browser-failed.ts";
import { browserSessionOf, valueOfAnswer } from "./browser-session-rpc.ts";
import type { BrowserSessionRpc } from "./browser-session-rpc.ts";
import type { ExcludedSites } from "./excluded-sites.ts";
import type { ComputerVisit, OwnerComputer } from "./owner-computer.ts";

const facts: BrowserEngineFacts = {
  name: "computer",
  hourCostUsd: defaultBehaviorConfig.ownerComputerHourCostUsd,
  signsRequests: false,
  failureReasons: browserFailureReasons.filter(
    (reason) => reason !== "rate_limited"
  ),
};

const openOn = async (
  computer: DurableObjectStub<OwnerComputer>,
  visit: ComputerVisit
) => {
  const opened = Promise.withResolvers<BrowserSessionRpc>();
  const closed = Promise.withResolvers<null>();
  const use = computer.useBrowser(visit, async (session) => {
    opened.resolve(session);
    await closed.promise;
  });
  const ended = (async () => {
    valueOfAnswer(await use);
    throw new BrowserFailed({
      reason: "connection_dropped",
      detail: "the Owner Computer ended the session",
    });
  })();
  const session = await Promise.race([opened.promise, ended]);
  return {
    session,
    close: async () => {
      closed.resolve(null);
      await ended.catch(() => null);
    },
  };
};

export const computerEngine = (
  computers: DurableObjectNamespace<OwnerComputer>,
  ownerId: OwnerId,
  excludedSites: ExcludedSites
) =>
  Layer.succeed(BrowserEngine, {
    facts,
    excludedSites,
    open: (visitor) =>
      Effect.acquireRelease(
        Effect.tryPromise({
          try: () =>
            openOn(computers.getByName(ownerId), {
              ...visitor,
              excludedSites,
            }),
          catch: (error) => browserFailedOf(error, "engine_unavailable"),
        }),
        ({ close }) => Effect.promise(close)
      ).pipe(Effect.map(({ session }) => browserSessionOf(session))),
  });
