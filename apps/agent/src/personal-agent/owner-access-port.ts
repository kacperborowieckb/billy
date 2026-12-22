import type { Connection } from "agents";
import { RpcTarget } from "cloudflare:workers";
import { DateTime, Effect } from "effect";

import type { BackgroundJobsPort } from "../background-job/background-jobs-port.ts";
import { policyViolation } from "./device-socket.ts";
import type { ownerAccess } from "./owner-access.ts";

export const accessEndedReason = "The access of the Owner ended";

export const dataDeletedReason = "The data of the Owner is deleted";

export const closeForEndedAccess = (connection: Connection) =>
  connection.close(policyViolation, accessEndedReason);

interface OwnerAccessHost {
  readonly access: ReturnType<typeof ownerAccess>;
  readonly connections: () => Iterable<Connection>;
  readonly backgroundJobs: () => BackgroundJobsPort;
  readonly destroyComputer: () => Promise<void>;
  readonly startAgain: () => Promise<void>;
  readonly storage: Pick<
    DurableObjectStorage,
    "deleteAlarm" | "deleteAll" | "sync"
  >;
  readonly abort: (reason: string) => void;
}

export class OwnerAccessPort extends RpcTarget {
  private readonly host: OwnerAccessHost;

  constructor(host: OwnerAccessHost) {
    super();
    this.host = host;
  }

  async end(): Promise<void> {
    const now = await Effect.runPromise(DateTime.now);
    this.host.access.end(DateTime.formatIso(now));
    for (const connection of this.host.connections()) {
      closeForEndedAccess(connection);
    }
  }

  abortRunningWork(): void {
    this.host.abort(accessEndedReason);
  }

  async stopBackgroundJobs(): Promise<void> {
    await this.host.backgroundJobs().stopEveryJob();
  }

  async restore(): Promise<void> {
    this.host.access.restore();
    await this.host.startAgain();
  }

  async deleteOwnerData(): Promise<void> {
    const { backgroundJobs, destroyComputer, storage } = this.host;
    await this.end();
    await backgroundJobs().deleteEveryJob();
    await destroyComputer();
    await storage.deleteAlarm();
    await storage.deleteAll();
    await storage.sync();
    this.host.abort(dataDeletedReason);
  }
}
