import { Effect, Option, Schema } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import {
  earlierVersionRunsText,
  unfinishedUpdateText,
  unknownStateText,
} from "./setup-texts.ts";

const DeploymentsSchema = Schema.Struct({
  deployments: Schema.NonEmptyArray(Schema.Struct({ id: Schema.String })),
});

export const readDeploymentId = (api: AccountApi, worker: string) =>
  api
    .read(`workers/scripts/${worker}/deployments`, DeploymentsSchema)
    .pipe(Effect.map(({ deployments: [newest] }) => newest.id));

export const adviceAfterFailedUpdate = (
  api: AccountApi,
  { worker, instance }: { readonly worker: string; readonly instance: string },
  earlierDeploymentId: string
) =>
  readDeploymentId(api, worker).pipe(
    Effect.option,
    Effect.map(
      Option.match({
        onNone: () => unknownStateText(instance),
        onSome: (deploymentId) =>
          deploymentId === earlierDeploymentId
            ? earlierVersionRunsText(instance)
            : unfinishedUpdateText(instance),
      })
    )
  );
