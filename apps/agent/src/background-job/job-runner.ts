import { Effect, Option } from "effect";

import { BackgroundJobs } from "./background-jobs.ts";

export interface JobRunner {
  readonly jobId: string;
  readonly runnerId?: string | undefined;
}

export const isReplacedRunner = ({ jobId, runnerId }: JobRunner) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.byId(jobId)),
    Effect.map(
      Option.exists(
        ({ workflowInstanceId }) =>
          runnerId !== undefined && workflowInstanceId !== runnerId
      )
    )
  );
