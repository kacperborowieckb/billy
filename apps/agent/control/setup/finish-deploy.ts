import { Console, Effect, Option, Schema } from "effect";

import { missingAsNone } from "../cloudflare/cloudflare-api.ts";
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

const isDeployComplete = Effect.fnUntraced(function* isDeployComplete(
  api: AccountApi,
  { worker, workflow }: InstanceNames
) {
  const workerPath = `workers/scripts/${worker}`;
  const address = yield* api.read(`${workerPath}/subdomain`, AddressSchema);
  const { schedules } = yield* api.read(
    `${workerPath}/schedules`,
    SchedulesSchema
  );
  const owned = yield* api
    .read(`workflows/${workflow}`, WorkflowSchema)
    .pipe(missingAsNone);
  return (
    address.enabled &&
    schedules.length > 0 &&
    Option.isSome(owned) &&
    owned.value.script_name === worker
  );
});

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
