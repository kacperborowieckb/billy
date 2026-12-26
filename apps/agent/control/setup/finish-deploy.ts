import { Console, Effect, Option, Schema } from "effect";

import { missingAsNone } from "../cloudflare/cloudflare-api.ts";
import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import { adviseOnFailure, deployTriggers } from "./deploy-instance.ts";
import type { InstanceConfig } from "./instance-config.ts";

const AddressSchema = Schema.Struct({ enabled: Schema.Boolean });

const SchedulesSchema = Schema.Struct({
  schedules: Schema.Array(Schema.Struct({ cron: Schema.String })),
});

const WorkflowSchema = Schema.Struct({ script_name: Schema.String });

const isSameSet = (one: readonly string[], other: readonly string[]) =>
  one.toSorted().join("\n") === other.toSorted().join("\n");

const isOwnedBy =
  (api: AccountApi, worker: string) =>
  ({ name }: { readonly name: string }) =>
    api
      .read(`workflows/${name}`, WorkflowSchema)
      .pipe(
        missingAsNone,
        Effect.map(
          Option.exists(({ script_name: script }) => script === worker)
        )
      );

const isDeployComplete = Effect.fnUntraced(function* isDeployComplete(
  api: AccountApi,
  { name: worker, triggers, workflows = [] }: InstanceConfig
) {
  const workerPath = `workers/scripts/${worker}`;
  const address = yield* api.read(`${workerPath}/subdomain`, AddressSchema);
  const { schedules } = yield* api.read(
    `${workerPath}/schedules`,
    SchedulesSchema
  );
  const ownedWorkflows = yield* Effect.filter(
    workflows,
    isOwnedBy(api, worker)
  );
  return (
    address.enabled &&
    isSameSet(
      schedules.map(({ cron }) => cron),
      triggers?.crons ?? []
    ) &&
    ownedWorkflows.length === workflows.length
  );
});

export const finishStoppedDeploy = Effect.fnUntraced(
  function* finishStoppedDeploy(
    api: AccountApi,
    config: InstanceConfig,
    advice: string
  ) {
    if (yield* isDeployComplete(api, config)) {
      return;
    }
    yield* Console.log("The last deploy did not finish. Finishing it...");
    yield* deployTriggers(config).pipe(adviseOnFailure(Effect.succeed(advice)));
  }
);
