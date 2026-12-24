import { RpcTarget } from "cloudflare:workers";
import { Effect } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { partRunOf } from "../job-part/part-ids.ts";
import { isPartRunning } from "../job-part/part-turn.ts";
import { planJobAfterJob } from "../planned-job/plan-next-job.ts";
import { tendBackgroundJobs } from "./job-end.ts";
import {
  deleteEveryBackgroundJob,
  forgetEveryBackgroundJob,
} from "./job-forget.ts";
import { keepGoingWaitOf } from "./job-limits.ts";
import { ownWorkWaitOf } from "./job-own-work-wait.ts";
import { ownerWaitOf } from "./job-owner-wait.ts";
import { placeWaitOf } from "./job-place-wait.ts";
import { failJob, openTurnOfJob } from "./job-runner-turn.ts";
import { isReplacedRunner } from "./job-runner.ts";
import type { JobRunner } from "./job-runner.ts";
import { stopEveryBackgroundJob } from "./job-stop.ts";
import type { OwnerWait } from "./run-job-turn.ts";

type PortEffect =
  | ReturnType<typeof openTurnOfJob>
  | ReturnType<typeof failJob>
  | ReturnType<typeof ownerWaitOf>
  | ReturnType<typeof keepGoingWaitOf>
  | ReturnType<typeof ownWorkWaitOf>
  | ReturnType<typeof placeWaitOf>
  | ReturnType<typeof tendBackgroundJobs>
  | ReturnType<typeof planJobAfterJob>
  | ReturnType<typeof stopEveryBackgroundJob>
  | typeof deleteEveryBackgroundJob
  | typeof forgetEveryBackgroundJob;

const isWithoutWork = (runner: JobRunner) => {
  const partRun = partRunOf(runner.jobId, runner.runnerId);
  return partRun === undefined
    ? isReplacedRunner(runner)
    : isPartRunning(partRun).pipe(Effect.map((running) => !running));
};

const whileItHasWork = <Failure, Needs>(
  runner: JobRunner,
  wait: Effect.Effect<OwnerWait, Failure, Needs>
) =>
  isWithoutWork(runner).pipe(
    Effect.flatMap((ended) =>
      ended ? Effect.succeed<OwnerWait>("Ended") : wait
    )
  );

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

  openJobTurn(jobId: string, stepNumber: number, runnerId?: string) {
    return this.host.run(
      openTurnOfJob(runnerId, {
        jobId,
        stepNumber,
        behavior: this.host.behavior,
        onMessageWaits: () => this.tendSoon(),
      })
    );
  }

  async ownerWaitOf(jobId: string, stepNumber: number, runnerId?: string) {
    await this.tend();
    return await this.host.run(
      whileItHasWork({ jobId, runnerId }, ownerWaitOf(jobId, stepNumber))
    );
  }

  async keepGoingWaitOf(jobId: string, runnerId?: string) {
    await this.tend();
    return await this.host.run(
      whileItHasWork({ jobId, runnerId }, keepGoingWaitOf(jobId))
    );
  }

  ownWorkWaitOf(jobId: string, runnerId?: string) {
    return this.host.run(
      whileItHasWork({ jobId, runnerId }, ownWorkWaitOf(jobId))
    );
  }

  async placeWaitOf(jobId: string, runnerId?: string) {
    await this.tend();
    return await this.host.run(
      whileItHasWork({ jobId, runnerId }, placeWaitOf(jobId))
    );
  }

  async failBackgroundJob(jobId: string, runnerId?: string) {
    if (await this.host.run(failJob({ jobId, runnerId }))) {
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
      await this.host.run(planJobAfterJob(this.host.behavior));
    }
  }

  private tendSoon() {
    this.host.waitUntil(this.tendThenAnswerDueEvents());
  }
}
