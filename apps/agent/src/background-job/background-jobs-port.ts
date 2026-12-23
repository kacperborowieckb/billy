import { RpcTarget } from "cloudflare:workers";
import type { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { failJob, openTurnOfJob } from "./job-by-origin.ts";
import { tendBackgroundJobs } from "./job-end.ts";
import {
  deleteEveryBackgroundJob,
  forgetEveryBackgroundJob,
} from "./job-forget.ts";
import { keepGoingWaitOf } from "./job-limits.ts";
import { ownWorkWaitOf } from "./job-own-work-wait.ts";
import { ownerWaitOf } from "./job-owner-wait.ts";
import { placeWaitOf } from "./job-place-wait.ts";
import { stopEveryBackgroundJob } from "./job-stop.ts";

type PortEffect =
  | ReturnType<typeof openTurnOfJob>
  | ReturnType<typeof failJob>
  | ReturnType<typeof ownerWaitOf>
  | ReturnType<typeof keepGoingWaitOf>
  | ReturnType<typeof ownWorkWaitOf>
  | ReturnType<typeof placeWaitOf>
  | ReturnType<typeof tendBackgroundJobs>
  | ReturnType<typeof stopEveryBackgroundJob>
  | typeof deleteEveryBackgroundJob
  | typeof forgetEveryBackgroundJob;

export type RunInAgent = <Value, Failure>(
  effect: Effect.Effect<Value, Failure, Effect.Services<PortEffect>>
) => Promise<Value>;

export interface PortHost {
  readonly run: RunInAgent;
  readonly behavior: BehaviorConfig;
  readonly mayMessageOwner: () => boolean;
  readonly queueTurnWhenDue: () => Promise<unknown>;
  readonly waitUntil: (work: Promise<unknown>) => void;
}

export class BackgroundJobsPort extends RpcTarget {
  private readonly host: PortHost;

  constructor(host: PortHost) {
    super();
    this.host = host;
  }

  openJobTurn(jobId: string, stepNumber: number) {
    return this.host.run(
      openTurnOfJob({
        jobId,
        stepNumber,
        behavior: this.host.behavior,
        onMessageWaits: () => this.tendSoon(),
      })
    );
  }

  async ownerWaitOf(jobId: string, stepNumber: number) {
    await this.tend();
    return await this.host.run(ownerWaitOf(jobId, stepNumber));
  }

  async keepGoingWaitOf(jobId: string) {
    await this.tend();
    return await this.host.run(keepGoingWaitOf(jobId));
  }

  ownWorkWaitOf(jobId: string) {
    return this.host.run(ownWorkWaitOf(jobId));
  }

  async placeWaitOf(jobId: string) {
    await this.tend();
    return await this.host.run(placeWaitOf(jobId));
  }

  async failBackgroundJob(jobId: string) {
    if (await this.host.run(failJob(jobId))) {
      this.tendSoon();
    }
  }

  forgetEveryJob() {
    return this.host.run(forgetEveryBackgroundJob);
  }

  stopEveryJob() {
    return this.host.run(stopEveryBackgroundJob());
  }

  deleteEveryJob() {
    return this.host.run(deleteEveryBackgroundJob);
  }

  async tend() {
    if (this.host.mayMessageOwner()) {
      await this.host.run(tendBackgroundJobs(this.host.behavior));
    }
  }

  private async tendThenAnswerDueEvents() {
    await this.tend();
    if (this.host.mayMessageOwner()) {
      await this.host.queueTurnWhenDue();
    }
  }

  private tendSoon() {
    this.host.waitUntil(this.tendThenAnswerDueEvents());
  }
}
