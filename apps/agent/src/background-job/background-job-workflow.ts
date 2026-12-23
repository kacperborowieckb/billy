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
import type { JobRunner } from "./job-runner.ts";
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

const waitsText = (costWaits: number, pauses: number) => {
  if (pauses === 0) {
    return costWaits === 0 ? "" : ` after cost wait ${costWaits}`;
  }
  return ` after cost wait ${costWaits} and pause ${pauses}`;
};

export const jobTurnStepName = (
  stepNumber: number,
  costWaits: number,
  pauses = 0
) => `job turn ${stepNumber}${waitsText(costWaits, pauses)}`;

export const costWaitStepName = (stepNumber: number, costWaits: number) =>
  `wait for the cost reset before job turn ${stepNumber}, wait ${costWaits}`;

export const failedJobStepName = "end the failed job";

export const ownerWaitCheckStepName = (stepNumber: number, wait: number) =>
  `check the cards of job turn ${stepNumber}, check ${wait}`;

export const ownerWaitStepName = (stepNumber: number, wait: number) =>
  `wait for the Owner after job turn ${stepNumber}, wait ${wait}`;

export const keepGoingCheckStepName = (
  stepNumber: number,
  pause: number,
  wait: number
) =>
  `check the Keep going answer before job turn ${stepNumber}, pause ${pause}, check ${wait}`;

export const keepGoingWaitStepName = (
  stepNumber: number,
  pause: number,
  wait: number
) =>
  `wait for Keep going before job turn ${stepNumber}, pause ${pause}, wait ${wait}`;

export const ownWorkCheckStepName = (
  stepNumber: number,
  pause: number,
  wait: number
) =>
  `check the pause of own work before job turn ${stepNumber}, pause ${pause}, check ${wait}`;

export const ownWorkWaitStepName = (
  stepNumber: number,
  pause: number,
  wait: number
) =>
  `wait for the resume of own work before job turn ${stepNumber}, pause ${pause}, wait ${wait}`;

export const placeCheckStepName = (
  stepNumber: number,
  pause: number,
  wait: number
) =>
  `check the place before job turn ${stepNumber}, pause ${pause}, check ${wait}`;

export const placeWaitStepName = (
  stepNumber: number,
  pause: number,
  wait: number
) =>
  `wait for a place before job turn ${stepNumber}, pause ${pause}, wait ${wait}`;

export const ownerWaitTimeout = "1 hour";

const endOfWait = (wait: Promise<unknown>) =>
  wait.then(() => "answered" as const).catch(() => "timed_out" as const);

interface AnswerWait {
  readonly checkStepName: (wait: number) => string;
  readonly waitStepName: (wait: number) => string;
  readonly check: (port: JobPortRpc) => PromiseLike<OwnerWait>;
  readonly wait: number;
}

interface RunningInstance {
  readonly ownerId: OwnerId;
  readonly runner: JobRunner;
}

interface JobPosition {
  readonly stepNumber: number;
  readonly costWaits: number;
  readonly pauses: number;
}

const cardsWaitOf = (
  { jobId, runnerId }: JobRunner,
  stepNumber: number
): AnswerWait => ({
  checkStepName: (wait) => ownerWaitCheckStepName(stepNumber, wait),
  waitStepName: (wait) => ownerWaitStepName(stepNumber, wait),
  check: (port) => port.ownerWaitOf(jobId, stepNumber, runnerId),
  wait: 1,
});

const keepGoingWaitOf = (
  { jobId, runnerId }: JobRunner,
  { stepNumber, pauses }: JobPosition
): AnswerWait => ({
  checkStepName: (wait) => keepGoingCheckStepName(stepNumber, pauses + 1, wait),
  waitStepName: (wait) => keepGoingWaitStepName(stepNumber, pauses + 1, wait),
  check: (port) => port.keepGoingWaitOf(jobId, runnerId),
  wait: 1,
});

const ownWorkWaitOf = (
  { jobId, runnerId }: JobRunner,
  { stepNumber, pauses }: JobPosition
): AnswerWait => ({
  checkStepName: (wait) => ownWorkCheckStepName(stepNumber, pauses + 1, wait),
  waitStepName: (wait) => ownWorkWaitStepName(stepNumber, pauses + 1, wait),
  check: (port) => port.ownWorkWaitOf(jobId, runnerId),
  wait: 1,
});

const placeWaitOf = (
  { jobId, runnerId }: JobRunner,
  { stepNumber, pauses }: JobPosition
): AnswerWait => ({
  checkStepName: (wait) => placeCheckStepName(stepNumber, pauses + 1, wait),
  waitStepName: (wait) => placeWaitStepName(stepNumber, pauses + 1, wait),
  check: (port) => port.placeWaitOf(jobId, runnerId),
  wait: 1,
});

const pauseWaits = {
  JobLimitReached: keepGoingWaitOf,
  OwnWorkPaused: ownWorkWaitOf,
  WaitsForPlace: placeWaitOf,
} as const;

const isPause = (
  result: JobStepResult
): result is Extract<
  JobStepResult,
  { readonly _tag: keyof typeof pauseWaits }
> => result._tag in pauseWaits;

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
    { ownerId, runner }: RunningInstance,
    stepNumber: number
  ): Promise<JobStepResult> {
    using port = await this.portOf(ownerId);
    return await Effect.runPromise(
      runJobTurn(
        port,
        { runner, stepNumber },
        this.jobTurnModels(this.env, ownerId)
      )
    );
  }

  private async nextResult(
    instance: RunningInstance,
    step: WorkflowStep,
    { stepNumber, costWaits, pauses }: JobPosition
  ) {
    try {
      return await step.do(
        jobTurnStepName(stepNumber, costWaits, pauses),
        jobTurnStepConfig,
        () => this.jobTurn(instance, stepNumber)
      );
    } catch {
      await step.do(failedJobStepName, endStepConfig, async () => {
        using port = await this.portOf(instance.ownerId);
        await port.failBackgroundJob(
          instance.runner.jobId,
          instance.runner.runnerId
        );
      });
      return { _tag: "Ended" } satisfies JobStepResult;
    }
  }

  private async answerOf(
    { ownerId }: RunningInstance,
    step: WorkflowStep,
    answerWait: AnswerWait
  ) {
    return await step.do(
      answerWait.checkStepName(answerWait.wait),
      endStepConfig,
      async () => {
        using port = await this.portOf(ownerId);
        return await answerWait.check(port);
      }
    );
  }

  private async waitForAnswer(
    instance: RunningInstance,
    step: WorkflowStep,
    answerWait: AnswerWait
  ): Promise<Exclude<OwnerWait, "Waits">> {
    const state = await this.answerOf(instance, step, answerWait);
    if (state !== "Waits") {
      return state;
    }
    await endOfWait(
      step.waitForEvent(answerWait.waitStepName(answerWait.wait), {
        type: ownerAnsweredEventType,
        timeout: ownerWaitTimeout,
      })
    );
    return await this.waitForAnswer(instance, step, {
      ...answerWait,
      wait: answerWait.wait + 1,
    });
  }

  private async runFrom(
    instance: RunningInstance,
    step: WorkflowStep,
    position: JobPosition
  ): Promise<JobStepResult> {
    const result = await this.nextResult(instance, step, position);
    if (result._tag === "CostLimitReached") {
      const costWaits = position.costWaits + 1;
      await step.sleepUntil(
        costWaitStepName(position.stepNumber, costWaits),
        new Date(result.resetsAt)
      );
      return await this.runFrom(instance, step, { ...position, costWaits });
    }
    if (isPause(result)) {
      const answered = await this.waitForAnswer(
        instance,
        step,
        pauseWaits[result._tag](instance.runner, position)
      );
      if (answered === "Ended") {
        return { _tag: "Ended" };
      }
      return await this.runFrom(instance, step, {
        ...position,
        pauses: position.pauses + 1,
      });
    }
    if (result._tag === "WaitsForOwner") {
      const answered = await this.waitForAnswer(
        instance,
        step,
        cardsWaitOf(instance.runner, position.stepNumber)
      );
      if (answered === "Ended") {
        return { _tag: "Ended" };
      }
    }
    if (result._tag === "Continued" || result._tag === "WaitsForOwner") {
      return await this.runFrom(instance, step, {
        stepNumber: position.stepNumber + 1,
        costWaits: 0,
        pauses: 0,
      });
    }
    return result;
  }

  override async run(
    event: Readonly<WorkflowEvent<JobWorkflowParams>>,
    step: WorkflowStep
  ) {
    const { ownerId, jobId, stepNumber = 1 } = event.payload;
    const runner = { jobId, runnerId: event.instanceId };
    const ended = await this.runFrom({ ownerId, runner }, step, {
      stepNumber,
      costWaits: 0,
      pauses: 0,
    });
    return { ended: ended._tag };
  }
}
