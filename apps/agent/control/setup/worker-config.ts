import { Effect } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";
import type { InstanceNames } from "../instance/instance-names.ts";
import type { InstanceWorker } from "../instance/instance-worker.ts";
import { hasPreviewUrls } from "../instance/worker-address.ts";
import { instanceConfigOf } from "./instance-config.ts";
import type { InstanceConfigOptions } from "./instance-config.ts";
import type { Release } from "./release.ts";
import { SetupFailed } from "./setup-failed.ts";

export interface DeployedInstance {
  readonly api: AccountApi;
  readonly names: InstanceNames;
  readonly worker: InstanceWorker;
  readonly release: Release;
}

export const configOfWorker = Effect.fnUntraced(function* configOfWorker(
  {
    api,
    names,
    worker: { name, databaseId, bucket, runtimeSettings },
    release: { shipped },
  }: DeployedInstance,
  changes: Pick<InstanceConfigOptions, "vars" | "chromeImage">
) {
  if (databaseId === undefined) {
    return yield* new SetupFailed({
      message: `The Worker ${name} has no Directory, so setup changed nothing.`,
    });
  }
  return instanceConfigOf({
    shipped,
    names,
    accountId: api.account.id,
    databaseId,
    bucket,
    runtimeSettings,
    previewUrls: yield* hasPreviewUrls(api, name),
    ...changes,
  });
});
