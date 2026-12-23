import { Context, Effect, Layer } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { JobWorkflowFailed } from "./job-workflow-failed.ts";

export interface JobWorkflowParams {
  readonly ownerId: OwnerId;
  readonly jobId: string;
  readonly stepNumber?: number;
}

export type JobWorkflowBinding = Pick<
  Workflow<JobWorkflowParams>,
  "create" | "get"
>;

export const ownerAnsweredEventType = "owner-answered";

export const isMissingInstance = (cause: unknown) =>
  /not[ _.-]?found/iu.test(String(cause));

const makeJobWorkflows = (binding: () => JobWorkflowBinding) => {
  const start = (runnerId: string, params: JobWorkflowParams) =>
    Effect.tryPromise({
      try: () => binding().create({ id: runnerId, params }),
      catch: (cause) => new JobWorkflowFailed({ action: "start", cause }),
    }).pipe(Effect.map((instance) => instance.id));

  const startOnce = (runnerId: string, params: JobWorkflowParams) =>
    start(runnerId, params).pipe(
      Effect.catchTag("JobWorkflowFailed", (failure) =>
        Effect.tryPromise({
          try: () => binding().get(runnerId),
          catch: () => failure,
        }).pipe(Effect.map((instance) => instance.id))
      )
    );

  const deleteInstance = (instanceId: string) =>
    Effect.tryPromise({
      try: () => binding().get(instanceId),
      catch: (cause) => cause,
    }).pipe(
      Effect.flatMap((instance) =>
        Effect.tryPromise({
          try: () => instance.delete(),
          catch: (cause) => cause,
        })
      ),
      Effect.matchEffect({
        onSuccess: () => Effect.void,
        onFailure: (cause) =>
          isMissingInstance(cause)
            ? Effect.void
            : Effect.fail(new JobWorkflowFailed({ action: "delete", cause })),
      })
    );

  const deleteInstances = (instanceIds: readonly string[]) =>
    Effect.forEach(instanceIds, deleteInstance, { discard: true });

  const wake = (instanceId: string) =>
    Effect.tryPromise({
      try: async () => {
        const instance = await binding().get(instanceId);
        await instance.sendEvent({ type: ownerAnsweredEventType, payload: {} });
      },
      catch: (cause) => new JobWorkflowFailed({ action: "wake", cause }),
    });

  return { start, startOnce, deleteInstances, wake };
};

export class JobWorkflows extends Context.Service<
  JobWorkflows,
  ReturnType<typeof makeJobWorkflows>
>()("JobWorkflows") {
  static readonly layer = (binding: () => JobWorkflowBinding) =>
    Layer.sync(JobWorkflows, () => makeJobWorkflows(binding));
}
