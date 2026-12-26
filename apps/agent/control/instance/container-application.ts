import { Effect, Schema } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import type { InstanceNames } from "./instance-names.ts";

const ContainerApplicationSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  durable_objects: Schema.optionalKey(
    Schema.NullOr(Schema.Struct({ namespace_id: Schema.String }))
  ),
});

export const listContainerApplications = (api: AccountApi) =>
  api.read("containers/applications", Schema.Array(ContainerApplicationSchema));

export const hasContainerApplication = (
  api: AccountApi,
  { containerApplication }: InstanceNames
) =>
  listContainerApplications(api).pipe(
    Effect.map((applications) =>
      applications.some(({ name }) => name === containerApplication)
    ),
    Effect.catchTag("CloudflareRefused", () => Effect.succeed(false))
  );

const DeployedContainersSchema = Schema.Struct({
  default_environment: Schema.Struct({
    script: Schema.Struct({
      containers: Schema.optionalKey(
        Schema.NullOr(
          Schema.Array(Schema.Struct({ class_name: Schema.String }))
        )
      ),
    }),
  }),
});

export const isLinkedToContainer = Effect.fnUntraced(
  function* isLinkedToContainer(
    api: AccountApi,
    { worker, containerApplication }: InstanceNames
  ) {
    const { default_environment: deployed } = yield* api.read(
      `workers/services/${worker}`,
      DeployedContainersSchema
    );
    const isNamedByWorker = (deployed.script.containers ?? []).some(
      ({ class_name: className }) => className === "OwnerComputer"
    );
    const applications = yield* listContainerApplications(api);
    return (
      isNamedByWorker &&
      applications.some(({ name }) => name === containerApplication)
    );
  }
);
