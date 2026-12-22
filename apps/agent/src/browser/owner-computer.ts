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
import { SessionEnd } from "./session-end.ts";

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

export interface BrowserUser {
  readonly untilClosed: () => Promise<void>;
  readonly machineStarts: () => Promise<void>;
  readonly use: (session: BrowserSessionRpc) => Promise<void>;
}

interface MachineSession {
  readonly container: Container;
  readonly visit: ComputerVisit;
  readonly user: BrowserUser;
  readonly session: SessionEnd;
}

const endWithItsUser = async (user: BrowserUser, session: SessionEnd) => {
  try {
    await user.untilClosed();
  } finally {
    session.end();
  }
};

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

  private readonly sessions = new Set<SessionEnd>();

  protected machine(): Container | undefined {
    return this.ctx.container;
  }

  async useBrowser(
    visit: ComputerVisit,
    user: BrowserUser
  ): Promise<BrowserAnswer<null>> {
    const session = new SessionEnd();
    this.sessions.add(session);
    this.ctx.waitUntil(endWithItsUser(user, session).catch(() => null));
    try {
      return await browserAnswerOf(async () => {
        await this.inTurn(session, () => this.runMachine(visit, user, session));
        return null;
      }, "engine_unavailable");
    } finally {
      this.sessions.delete(session);
    }
  }

  async destroyMachine(): Promise<void> {
    for (const session of this.sessions) {
      session.end();
    }
    await this.queue.run(machineQueue, async () => {
      const container = this.machine();
      if (container !== undefined) {
        await stopMachine(container);
      }
    });
  }

  private async inTurn(session: SessionEnd, work: () => Promise<void>) {
    let isWaiting = true;
    const turn = this.queue.run(machineQueue, async () => {
      isWaiting = false;
      session.throwIfEnded();
      await work();
    });
    await Promise.race([
      turn,
      session.promise.then(() => (isWaiting ? undefined : turn)),
    ]);
  }

  private async runMachine(
    visit: ComputerVisit,
    user: BrowserUser,
    session: SessionEnd
  ) {
    const container = this.configuredMachine();
    await stopMachine(container);
    try {
      await user.machineStarts();
      await startMachine(container, visit);
      await Promise.race([
        this.withConnection({ container, visit, user, session }),
        session.promise,
      ]);
    } finally {
      await stopMachine(container);
    }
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

  private async withConnection({
    container,
    visit: { excludedSites },
    user,
    session,
  }: MachineSession) {
    const port = container.getTcpPort(devtoolsPort);
    const path = await this.waitForDebuggerPath(port, session);
    session.throwIfEnded();
    const connection = new CdpConnection(
      devtoolsSocketOf(
        await port.fetch(`http://localhost${path}`, {
          headers: { Upgrade: "websocket" },
        })
      )
    );
    try {
      session.throwIfEnded();
      const tab = await BrowserTab.open(connection, excludedSites);
      await Promise.race([
        user.use(new BrowserTabSession(tab)),
        session.promise,
      ]);
    } finally {
      connection.close();
    }
  }

  private async waitForDebuggerPath(port: Fetcher, session: SessionEnd) {
    const deadline = Date.now() + this.startTimeoutMillis;
    while (Date.now() < deadline) {
      session.throwIfEnded();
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
