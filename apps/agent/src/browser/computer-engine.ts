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

type ComputerStub = DurableObjectStub<OwnerComputer>;

const facts: BrowserEngineFacts = {
  name: "computer",
  hourCostUsd: defaultBehaviorConfig.ownerComputerHourCostUsd,
  signsRequests: false,
  canStopSending: true,
  failureReasons: browserFailureReasons.filter(
    (reason) => reason !== "rate_limited"
  ),
};

const destroyLostMachine = async (freshComputer: () => ComputerStub) => {
  try {
    await freshComputer().destroyMachine();
  } catch (error) {
    console.warn("A lost machine of the Owner Computer stays on", error);
  }
};

const askForBrowser = (
  freshComputer: () => ComputerStub,
  visit: ComputerVisit
) => {
  const computer = freshComputer();
  const opened = Promise.withResolvers<BrowserSessionRpc>();
  const closed = Promise.withResolvers<undefined>();
  let machineStartedAt: number | undefined;
  const answer = computer.useBrowser(visit, {
    untilClosed: () => closed.promise,
    machineStarts: () => {
      machineStartedAt = Date.now();
      return Promise.resolve();
    },
    use: async (session) => {
      opened.resolve(session);
      await closed.promise;
    },
  });
  const ended = (async () => {
    valueOfAnswer(
      await answer.catch(async (error: unknown) => {
        await destroyLostMachine(freshComputer);
        throw error;
      })
    );
    throw new BrowserFailed({
      reason: "connection_dropped",
      detail: "the Owner Computer ended the session",
    });
  })();
  const machineMillis = ended
    .catch(() => null)
    .then(() =>
      machineStartedAt === undefined ? undefined : Date.now() - machineStartedAt
    );
  return {
    session: Promise.race([opened.promise, ended]),
    close: () => {
      closed.resolve(undefined);
      return machineMillis;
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
    maySendForms: facts.canStopSending,
    open: (visitor, recordMachineTime) =>
      Effect.acquireRelease(
        Effect.sync(() =>
          askForBrowser(() => computers.getByName(ownerId), {
            ...visitor,
            excludedSites,
          })
        ),
        ({ close }) =>
          Effect.promise(close).pipe(
            Effect.flatMap((machineMillis) =>
              machineMillis === undefined
                ? Effect.void
                : recordMachineTime(machineMillis)
            )
          )
      ).pipe(
        Effect.flatMap(({ session }) =>
          Effect.tryPromise({
            try: () => session,
            catch: (error) => browserFailedOf(error, "engine_unavailable"),
          })
        ),
        Effect.map(browserSessionOf)
      ),
  });
