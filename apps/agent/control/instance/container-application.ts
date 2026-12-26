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
