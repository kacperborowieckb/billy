import { Effect, Schema } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";

const SubdomainSchema = Schema.Struct({ subdomain: Schema.String });

export const readSubdomain = (api: AccountApi) =>
  api.read("workers/subdomain", SubdomainSchema);

const PreviewUrlsSchema = Schema.Struct({ previews_enabled: Schema.Boolean });

export const hasPreviewUrls = (api: AccountApi, worker: string) =>
  api
    .read(`workers/scripts/${worker}/subdomain`, PreviewUrlsSchema)
    .pipe(Effect.map(({ previews_enabled: isOn }) => isOn));

export const workerUrlOf = (worker: string, subdomain: string) =>
  `https://${worker}.${subdomain}.workers.dev`;
