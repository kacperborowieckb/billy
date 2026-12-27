import { DurableObject } from "cloudflare:workers";

import { KeyedQueue } from "../mcp/keyed-queue.ts";
import type { BrowserVisitor } from "./browser-engine.ts";
import { BrowserFailed } from "./browser-failed.ts";
import { browserAnswerOf, valueOfAnswer } from "./browser-session-rpc.ts";
import type {
  BrowserAnswer,
  BrowserSessionRpc,
} from "./browser-session-rpc.ts";
import { BrowserTabSession } from "./browser-tab-session.ts";
import { BrowserTab } from "./browser-tab.ts";
import { CdpConnection } from "./cdp-connection.ts";
import { ChromeSnapshots } from "./chrome-snapshots.ts";
import { stopMachine } from "./computer-machine.ts";
import { devtoolsSocketOf } from "./devtools-socket.ts";
import type { ExcludedSites } from "./excluded-sites.ts";
import { SessionEnd } from "./session-end.ts";
import {
  keepMachineOn,
  MachineLostError,
  startChromeMachine,
} from "./start-chrome-machine.ts";

const machineQueue = "machine";
const startTimeoutMillis = 60_000;

const snapshotKeeperName = "chrome-snapshot-keeper";

export interface ComputerVisit extends BrowserVisitor {
  readonly excludedSites: ExcludedSites;
}

export interface BrowserUser {
  readonly untilClosed: () => Promise<void>;
  readonly machineStarts: () => Promise<void>;
  readonly use: (session: BrowserSessionRpc) => Promise<void>;
}

export interface ComputerBindings {
  readonly OWNER_COMPUTER: DurableObjectNamespace<OwnerComputer>;
}

export const chromeSnapshotKeeperOf = ({ OWNER_COMPUTER }: ComputerBindings) =>
  OWNER_COMPUTER.getByName(snapshotKeeperName);

interface MachineSession {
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

export class OwnerComputer extends DurableObject<ComputerBindings> {
  protected readonly startTimeoutMillis: number = startTimeoutMillis;

  private readonly queue = new KeyedQueue();

  private readonly sessions = new Set<SessionEnd>();

  private readonly snapshots = new ChromeSnapshots(this.ctx.storage, () =>
    this.configuredMachine()
  );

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
        await this.inTurn(session, () =>
          this.runMachine({ visit, user, session })
        );
        return null;
      }, "engine_unavailable");
    } finally {
      this.sessions.delete(session);
    }
  }

  usableChromeSnapshot(lostId?: string): Promise<BrowserAnswer<string>> {
    return this.untilMade(() => this.snapshots.usableId(lostId));
  }

  freshChromeSnapshot(): Promise<BrowserAnswer<string>> {
    return this.untilMade(() => this.snapshots.freshId());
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

  private untilMade(snapshotId: () => Promise<string>) {
    const answer = browserAnswerOf(snapshotId, "engine_unavailable");
    this.ctx.waitUntil(answer);
    return answer;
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

  private async runMachine(machineSession: MachineSession) {
    const { session } = machineSession;
    const snapshotId = await this.chromeSnapshotFor(session);
    try {
      await this.runFromSnapshot(snapshotId, machineSession);
    } catch (error) {
      if (!(error instanceof MachineLostError)) {
        throw error;
      }
      const newId = await this.chromeSnapshotFor(session, snapshotId);
      await this.runFromSnapshot(newId, machineSession);
    }
  }

  private async chromeSnapshotFor(session: SessionEnd, lostId?: string) {
    const answer = await Promise.race([
      chromeSnapshotKeeperOf(this.env).usableChromeSnapshot(lostId),
      session.promise,
    ]);
    session.throwIfEnded();
    return valueOfAnswer(answer as BrowserAnswer<string>);
  }

  private async runFromSnapshot(
    snapshotId: string,
    machineSession: MachineSession
  ) {
    const container = this.configuredMachine();
    await stopMachine(container);
    try {
      await machineSession.user.machineStarts();
      await Promise.race([
        this.withConnection(container, snapshotId, machineSession),
        machineSession.session.promise,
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

  private async withConnection(
    container: Container,
    snapshotId: string,
    { visit, user, session }: MachineSession
  ) {
    const { port, path } = await startChromeMachine({
      container,
      snapshotId,
      visitor: visit,
      timeoutMillis: this.startTimeoutMillis,
      session,
    });
    session.throwIfEnded();
    const connection = new CdpConnection(
      devtoolsSocketOf(
        await port.fetch(`http://localhost${path}`, {
          headers: { Upgrade: "websocket" },
        })
      )
    );
    const stopKeeping = keepMachineOn(container);
    try {
      session.throwIfEnded();
      const tab = await BrowserTab.open(connection, {
        excludedSites: visit.excludedSites,
        canStopSending: true,
      });
      await Promise.race([
        user.use(new BrowserTabSession(tab)),
        session.promise,
      ]);
    } finally {
      stopKeeping();
      await stopMachine(container);
      connection.close();
    }
  }
}
