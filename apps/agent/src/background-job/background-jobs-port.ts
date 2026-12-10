import { RpcTarget } from "cloudflare:workers";
import type { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { failBackgroundJob, tendBackgroundJobs } from "./job-end.ts";
import { forgetEveryBackgroundJob } from "./job-forget.ts";
import { keepGoingWaitOf } from "./job-limits.ts";
import { ownerWaitOf } from "./job-owner-wait.ts";
import { openJobTurn } from "./job-turn.ts";

type PortEffect =
  | ReturnType<typeof openJobTurn>
  | ReturnType<typeof failBackgroundJob>
  | ReturnType<typeof ownerWaitOf>
  | ReturnType<typeof keepGoingWaitOf>
  | ReturnType<typeof tendBackgroundJobs>
  | typeof forgetEveryBackgroundJob;

export type RunInAgent = <Value, Failure>(
  effect: Effect.Effect<Value, Failure, Effect.Services<PortEffect>>
) => Promise<Value>;

export interface PortHost {
  readonly run: RunInAgent;
  readonly behavior: BehaviorConfig;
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
      openJobTurn({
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

  async failBackgroundJob(jobId: string) {
    if (await this.host.run(failBackgroundJob(jobId))) {
      this.tendSoon();
    }
  }

  forgetEveryJob() {
    return this.host.run(forgetEveryBackgroundJob);
  }

  tend() {
    return this.host.run(tendBackgroundJobs(this.host.behavior));
  }

  private tendSoon() {
    this.host.waitUntil(this.tend());
  }
}
