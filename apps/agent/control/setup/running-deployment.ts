import { Effect, Option, Schema } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import {
  earlierVersionRunsText,
  unfinishedUpdateText,
  unknownStateText,
} from "./setup-texts.ts";

const DeploymentsSchema = Schema.Struct({
  deployments: Schema.NonEmptyArray(
    Schema.Struct({
      id: Schema.String,
      versions: Schema.NonEmptyArray(
        Schema.Struct({ version_id: Schema.String })
      ),
    })
  ),
});

export interface RunningDeployment {
  readonly id: string;
  readonly versionId: string;
}

export const readDeployment = (api: AccountApi, worker: string) =>
  api.read(`workers/scripts/${worker}/deployments`, DeploymentsSchema).pipe(
    Effect.map(({ deployments: [{ id, versions }] }): RunningDeployment => ({
      id,
      versionId: versions[0].version_id,
    }))
  );

const VersionsSchema = Schema.Struct({
  items: Schema.NonEmptyArray(Schema.Struct({ id: Schema.String })),
});

export const runsNewestVersion = Effect.fnUntraced(function* runsNewestVersion(
  api: AccountApi,
  worker: string
) {
  const {
    items: [newest],
  } = yield* api.read(`workers/scripts/${worker}/versions`, VersionsSchema);
  const {
    deployments: [{ versions }],
  } = yield* api.read(
    `workers/scripts/${worker}/deployments`,
    DeploymentsSchema
  );
  return versions.length === 1 && versions[0].version_id === newest.id;
});

export const adviceAfterFailedUpdate = (
  api: AccountApi,
  { worker, instance }: { readonly worker: string; readonly instance: string },
  earlier: RunningDeployment
) =>
  readDeployment(api, worker).pipe(
    Effect.option,
    Effect.map(
      Option.match({
        onNone: () => unknownStateText(instance),
        onSome: ({ id }) =>
          id === earlier.id
            ? earlierVersionRunsText(instance)
            : unfinishedUpdateText(instance),
      })
    )
  );
