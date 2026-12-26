import type { Redacted } from "effect";

import {
  modelPathVar,
  modelSecretNameOf,
} from "../../src/model-gateway/model-access.ts";
import type { ModelPath } from "../../src/model-gateway/model-access.ts";
import { webSearchProviderVar } from "../../src/web-search/web-search.ts";

export interface ModelChoice {
  readonly path: ModelPath;
  readonly secret: Redacted.Redacted;
}

const gatewayThatCloudflareMakes = "default";

const varsByPath: Readonly<
  Record<ModelPath, (accountId: string) => Readonly<Record<string, string>>>
> = {
  anthropic: () => ({
    [modelPathVar]: "anthropic",
    [webSearchProviderVar]: "off",
  }),
  "ai-gateway": (accountId) => ({
    [modelPathVar]: "ai-gateway",
    MODEL_BILLING: "unified-billing",
    AI_GATEWAY_URL: `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`,
    AI_GATEWAY_ID: gatewayThatCloudflareMakes,
  }),
};

export const modelVarsOf = (path: ModelPath, accountId: string) =>
  varsByPath[path](accountId);

export const modelSecretOf = ({ path, secret }: ModelChoice) => ({
  [modelSecretNameOf[path]]: secret,
});
