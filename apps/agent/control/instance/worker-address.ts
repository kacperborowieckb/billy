import { Schema } from "effect";

import type { AccountApi } from "../cloudflare/cloudflare-api.ts";

const SubdomainSchema = Schema.Struct({ subdomain: Schema.String });

export const readSubdomain = (api: AccountApi) =>
  api.read("workers/subdomain", SubdomainSchema);

export const workerUrlOf = (worker: string, subdomain: string) =>
  `https://${worker}.${subdomain}.workers.dev`;
