import { Console, Effect, Schema } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import type { InstanceNames } from "../instance/instance-names.ts";
import type { InstanceWorker } from "../instance/instance-worker.ts";
import { deployTriggers } from "./deploy-instance.ts";
import { instanceConfigOf } from "./instance-config.ts";
import { readShippedConfig } from "./shipped-config.ts";

const AddressSchema = Schema.Struct({ enabled: Schema.Boolean });

const SchedulesSchema = Schema.Struct({
  schedules: Schema.Array(Schema.Unknown),
});

const WorkflowSchema = Schema.Struct({ script_name: Schema.String });

const isDeployComplete = (
  api: AccountApi,
  { worker, workflow }: InstanceNames
) =>
  Effect.all(
    [
      api
        .read(`workers/scripts/${worker}/subdomain`, AddressSchema)
        .pipe(Effect.map(({ enabled }) => enabled)),
      api
        .read(`workers/scripts/${worker}/schedules`, SchedulesSchema)
        .pipe(Effect.map(({ schedules }) => schedules.length > 0)),
      api
        .read(`workflows/${workflow}`, WorkflowSchema)
        .pipe(Effect.map(({ script_name: owner }) => owner === worker)),
    ].map((check) => check.pipe(Effect.orElseSucceed(() => false)))
  ).pipe(Effect.map((checks) => checks.every(Boolean)));

export const finishStoppedDeploy = Effect.fnUntraced(
  function* finishStoppedDeploy(
    api: AccountApi,
    names: InstanceNames,
    {
      databaseId = "",
      advice,
    }: Pick<InstanceWorker, "databaseId"> & { readonly advice: string }
  ) {
    if (yield* isDeployComplete(api, names)) {
      return;
    }
    yield* Console.log("The last deploy did not finish. Finishing it...");
    const config = instanceConfigOf({
      shipped: yield* readShippedConfig,
      names,
      accountId: api.account.id,
      databaseId,
      vars: {},
    });
    yield* deployTriggers(config, advice);
  }
);
