import { DurableObject } from "cloudflare:workers";
import { Schema } from "effect";

import { KeyedQueue } from "../mcp/keyed-queue.ts";
import type { BrowserVisitor } from "./browser-engine.ts";
import { BrowserFailed } from "./browser-failed.ts";
import { browserAnswerOf } from "./browser-session-rpc.ts";
import type {
  BrowserAnswer,
  BrowserSessionRpc,
} from "./browser-session-rpc.ts";
import { BrowserTabSession } from "./browser-tab-session.ts";
import { BrowserTab } from "./browser-tab.ts";
import { CdpConnection } from "./cdp-connection.ts";
import { devtoolsSocketOf } from "./devtools-socket.ts";
import type { ExcludedSites } from "./excluded-sites.ts";

const machineQueue = "machine";
const imageName = "chrome";
const devtoolsPort = 8080;
const machine = { vcpu: 2, memoryMib: 6144, diskMb: 8000 };
const inactivityTimeoutMillis = 60_000;
const startTimeoutMillis = 4 * 60 * 1000;
const readyTimeoutMillis = 1500;
const readyRetryMillis = 500;

const VersionSchema = Schema.Struct({ webSocketDebuggerUrl: Schema.String });

export interface ComputerVisit extends BrowserVisitor {
  readonly excludedSites: ExcludedSites;
}

export type UseBrowser = (session: BrowserSessionRpc) => Promise<void>;

const debuggerPathOf = async (port: Fetcher) => {
  const response = await port.fetch("http://localhost/json/version", {
    signal: AbortSignal.timeout(readyTimeoutMillis),
  });
  const { webSocketDebuggerUrl } = Schema.decodeUnknownSync(VersionSchema)(
    await response.json()
  );
  return new URL(webSocketDebuggerUrl).pathname;
};

const startMachine = async (
  container: Container,
  { locale, timeZone }: BrowserVisitor
) => {
  const image = container.images[imageName];
  if (image === undefined) {
    throw new BrowserFailed({
      reason: "engine_unavailable",
      detail: `the Worker configuration names no image "${imageName}"`,
    });
  }
  container.start({
    image,
    instance: machine,
    enableInternet: true,
    env: { TZ: timeZone, BROWSER_LOCALE: locale },
  });
  await container.setInactivityTimeout(inactivityTimeoutMillis);
};

const stopMachine = async (container: Container) => {
  if (container.running) {
    await container.destroy();
  }
};

export class OwnerComputer extends DurableObject<unknown> {
  protected readonly startTimeoutMillis: number = startTimeoutMillis;

  private readonly queue = new KeyedQueue();

  protected machine(): Container | undefined {
    return this.ctx.container;
  }

  useBrowser(
    visit: ComputerVisit,
    use: UseBrowser
  ): Promise<BrowserAnswer<null>> {
    return this.queue.run(machineQueue, () =>
      browserAnswerOf(async () => {
        const container = this.configuredMachine();
        await stopMachine(container);
        try {
          await startMachine(container, visit);
          await this.withConnection(container, visit.excludedSites, use);
        } finally {
          await stopMachine(container);
        }
        return null;
      }, "engine_unavailable")
    );
  }

  private configuredMachine() {
    const container = this.machine();
    if (container === undefined) {
      throw new BrowserFailed({
        reason: "engine_unavailable",
        detail: "this Worker runs with no container",
      });
    }
    return container;
  }

  private async withConnection(
    container: Container,
    excludedSites: ExcludedSites,
    use: UseBrowser
  ) {
    const port = container.getTcpPort(devtoolsPort);
    const path = await this.waitForDebuggerPath(port);
    const connection = new CdpConnection(
      devtoolsSocketOf(
        await port.fetch(`http://localhost${path}`, {
          headers: { Upgrade: "websocket" },
        })
      )
    );
    try {
      await use(
        new BrowserTabSession(await BrowserTab.open(connection, excludedSites))
      );
    } finally {
      connection.close();
    }
  }

  private async waitForDebuggerPath(port: Fetcher) {
    const deadline = Date.now() + this.startTimeoutMillis;
    while (Date.now() < deadline) {
      try {
        // oxlint-disable-next-line no-await-in-loop
        return await debuggerPathOf(port);
      } catch {
        // oxlint-disable-next-line no-await-in-loop
        await scheduler.wait(readyRetryMillis);
      }
    }
    throw new BrowserFailed({
      reason: "engine_unavailable",
      detail: "Chrome did not start on the Owner Computer",
    });
  }
}
