import { Schema } from "effect";

import type { BrowserVisitor } from "./browser-engine.ts";
import { BrowserFailed } from "./browser-failed.ts";
import { startChromeScript } from "./chrome-scripts.ts";
import { machineSize } from "./computer-machine.ts";
import type { SessionEnd } from "./session-end.ts";

const devtoolsPort = 8080;
const inactivityTimeoutMillis = 60_000;
const keepOnMillis = 20_000;
const readyTimeoutMillis = 1500;
const readyRetryMillis = 500;

const VersionSchema = Schema.Struct({ webSocketDebuggerUrl: Schema.String });

export class MachineLostError extends Error {
  override readonly name = "MachineLostError";
}

export interface ChromeStart {
  readonly container: Container;
  readonly snapshotId: string;
  readonly visitor: BrowserVisitor;
  readonly timeoutMillis: number;
  readonly session: SessionEnd;
}

const debuggerPathOf = async (port: Fetcher) => {
  const response = await port.fetch("http://localhost/json/version", {
    signal: AbortSignal.timeout(readyTimeoutMillis),
  });
  const { webSocketDebuggerUrl } = Schema.decodeUnknownSync(VersionSchema)(
    await response.json()
  );
  return new URL(webSocketDebuggerUrl).pathname;
};

export const keepMachineOn = (container: Container) => {
  const timer = setInterval(async () => {
    try {
      await container.setInactivityTimeout(inactivityTimeoutMillis);
    } catch (error) {
      console.warn("The machine was not asked to stay on", error);
    }
  }, keepOnMillis);
  return () => clearInterval(timer);
};

const stopWatchOf = (container: Container) => {
  const watch = { hasStopped: false };
  const noteStop = async () => {
    try {
      await container.monitor();
    } finally {
      watch.hasStopped = true;
    }
  };
  noteStop().catch(() => null);
  return watch;
};

const startMachine = async ({
  container,
  snapshotId,
  visitor: { locale, timeZone },
}: ChromeStart) => {
  container.start({
    containerSnapshot: { id: snapshotId },
    entrypoint: ["sh", "-c", startChromeScript],
    instance: machineSize,
    enableInternet: true,
    env: { TZ: timeZone, BROWSER_LOCALE: locale },
  });
  const watch = stopWatchOf(container);
  await container.setInactivityTimeout(inactivityTimeoutMillis);
  return { watch, port: container.getTcpPort(devtoolsPort) };
};

const waitForChrome = async (start: ChromeStart) => {
  const { watch, port } = await startMachine(start);
  const deadline = Date.now() + start.timeoutMillis;
  while (Date.now() < deadline) {
    start.session.throwIfEnded();
    if (watch.hasStopped) {
      throw new MachineLostError("the machine stopped before Chrome answered");
    }
    try {
      // oxlint-disable-next-line no-await-in-loop
      return { port, path: await debuggerPathOf(port) };
    } catch {
      // oxlint-disable-next-line no-await-in-loop
      await scheduler.wait(readyRetryMillis);
    }
  }
  throw new BrowserFailed({
    reason: "engine_unavailable",
    detail: "Chrome did not start on the Owner Computer",
  });
};

export const startChromeMachine = async (start: ChromeStart) => {
  try {
    return await waitForChrome(start);
  } catch (error) {
    if (error instanceof BrowserFailed || error instanceof MachineLostError) {
      throw error;
    }
    throw new MachineLostError("the machine did not start", { cause: error });
  }
};
