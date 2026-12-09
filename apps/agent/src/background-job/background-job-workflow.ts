import { WorkflowEntrypoint } from "cloudflare:workers";
import type {
  WorkflowEvent,
  WorkflowStep,
  WorkflowStepConfig,
} from "cloudflare:workers";
import { Effect, Layer } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { personalAgentFor } from "../personal-agent/personal-agent.ts";
import {
  decodeTurnEnv,
  liveModelGateway,
} from "../personal-agent/turn-services.ts";
import { ownerAnsweredEventType } from "./job-workflows.ts";
import type { JobWorkflowParams } from "./job-workflows.ts";
import { runJobTurn } from "./run-job-turn.ts";
import type {
  JobPortRpc,
  JobStepResult,
  JobTurnModels,
  OwnerWait,
} from "./run-job-turn.ts";

export const jobTurnStepConfig: WorkflowStepConfig = {
  retries: { limit: 3, delay: "10 seconds", backoff: "exponential" },
  timeout: "15 minutes",
};

const endStepConfig: WorkflowStepConfig = {
  retries: { limit: 5, delay: "30 seconds", backoff: "exponential" },
  timeout: "1 minute",
};

export const jobTurnStepName = (stepNumber: number, costWaits: number) =>
  costWaits === 0
    ? `job turn ${stepNumber}`
    : `job turn ${stepNumber} after cost wait ${costWaits}`;

export const costWaitStepName = (stepNumber: number, costWaits: number) =>
  `wait for the cost reset before job turn ${stepNumber}, wait ${costWaits}`;

export const failedJobStepName = "end the failed job";

export const ownerWaitCheckStepName = (stepNumber: number, wait: number) =>
  `check the cards of job turn ${stepNumber}, check ${wait}`;

export const ownerWaitStepName = (stepNumber: number, wait: number) =>
  `wait for the Owner after job turn ${stepNumber}, wait ${wait}`;

export const ownerWaitTimeout = "8 days";

const endOfWait = (wait: Promise<unknown>) =>
  wait.then(() => "answered" as const).catch(() => "timed_out" as const);

interface OwnerWaitPosition {
  readonly stepNumber: number;
  readonly wait: number;
}

interface JobPosition {
  readonly stepNumber: number;
  readonly costWaits: number;
}

const liveJobTurnModels = (env: Env, ownerId: OwnerId): JobTurnModels =>
  Layer.unwrap(
    decodeTurnEnv(env).pipe(
      Effect.map((config) => liveModelGateway(config, ownerId))
    )
  );

export class BackgroundJob extends WorkflowEntrypoint<Env, JobWorkflowParams> {
  protected readonly jobTurnModels: (
    env: Env,
    ownerId: OwnerId
  ) => JobTurnModels = liveJobTurnModels;

  private async portOf(ownerId: OwnerId) {
    const agent = await personalAgentFor(this.env.PERSONAL_AGENT, ownerId);
    const port: unknown = await agent.backgroundJobs();
    return port as JobPortRpc;
  }

  private async jobTurn(
    ownerId: OwnerId,
    jobId: string,
    stepNumber: number
  ): Promise<JobStepResult> {
    using port = await this.portOf(ownerId);
    return await Effect.runPromise(
      runJobTurn(
        port,
        { jobId, stepNumber },
        this.jobTurnModels(this.env, ownerId)
      )
    );
  }

  private async nextResult(
    { ownerId, jobId }: JobWorkflowParams,
    step: WorkflowStep,
    { stepNumber, costWaits }: JobPosition
  ) {
    try {
      return await step.do(
        jobTurnStepName(stepNumber, costWaits),
        jobTurnStepConfig,
        () => this.jobTurn(ownerId, jobId, stepNumber)
      );
    } catch {
      await step.do(failedJobStepName, endStepConfig, async () => {
        using port = await this.portOf(ownerId);
        await port.failBackgroundJob(jobId);
      });
      return { _tag: "Ended" } satisfies JobStepResult;
    }
  }

  private async ownerWaitOf(
    { ownerId, jobId }: JobWorkflowParams,
    step: WorkflowStep,
    { stepNumber, wait }: OwnerWaitPosition
  ) {
    return await step.do(
      ownerWaitCheckStepName(stepNumber, wait),
      endStepConfig,
      async () => {
        using port = await this.portOf(ownerId);
        return await port.ownerWaitOf(jobId, stepNumber);
      }
    );
  }

  private async waitForOwner(
    params: JobWorkflowParams,
    step: WorkflowStep,
    position: OwnerWaitPosition
  ): Promise<Exclude<OwnerWait, "Waits">> {
    const state = await this.ownerWaitOf(params, step, position);
    if (state !== "Waits") {
      return state;
    }
    await endOfWait(
      step.waitForEvent(ownerWaitStepName(position.stepNumber, position.wait), {
        type: ownerAnsweredEventType,
        timeout: ownerWaitTimeout,
      })
    );
    return await this.waitForOwner(params, step, {
      ...position,
      wait: position.wait + 1,
    });
  }

  private async runFrom(
    params: JobWorkflowParams,
    step: WorkflowStep,
    position: JobPosition
  ): Promise<JobStepResult> {
    const result = await this.nextResult(params, step, position);
    if (result._tag === "CostLimitReached") {
      const costWaits = position.costWaits + 1;
      await step.sleepUntil(
        costWaitStepName(position.stepNumber, costWaits),
        new Date(result.resetsAt)
      );
      return await this.runFrom(params, step, { ...position, costWaits });
    }
    if (result._tag === "WaitsForOwner") {
      const answered = await this.waitForOwner(params, step, {
        stepNumber: position.stepNumber,
        wait: 1,
      });
      if (answered === "Ended") {
        return { _tag: "Ended" };
      }
    }
    if (result._tag === "Continued" || result._tag === "WaitsForOwner") {
      return await this.runFrom(params, step, {
        stepNumber: position.stepNumber + 1,
        costWaits: 0,
      });
    }
    return result;
  }

  override async run(
    event: Readonly<WorkflowEvent<JobWorkflowParams>>,
    step: WorkflowStep
  ) {
    const ended = await this.runFrom(event.payload, step, {
      stepNumber: 1,
      costWaits: 0,
    });
    return { ended: ended._tag };
  }
}
