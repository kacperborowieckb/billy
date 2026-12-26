import type { Redacted } from "effect";

import {
  modelPathVar,
  modelSecretNameOf,
} from "../../src/model-gateway/model-access.ts";
import type { ModelPath } from "../../src/model-gateway/model-access.ts";
import {
  webSearchOff,
  webSearchProviderVar,
} from "../../src/web-search/web-search.ts";
import type { Values } from "./instance-settings.ts";
import { shippedVar } from "./release.ts";
import type { ShippedConfig } from "./release.ts";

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
    [webSearchProviderVar]: webSearchOff,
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

export const varsAfterModelChange = (
  vars: Values,
  {
    path,
    accountId,
    shipped,
  }: {
    readonly path: ModelPath;
    readonly accountId: string;
    readonly shipped: ShippedConfig;
  }
): Values => {
  if (vars[modelPathVar] === path) {
    return vars;
  }
  const isSearchOff = vars[webSearchProviderVar] === webSearchOff;
  return {
    ...vars,
    ...(isSearchOff
      ? { [webSearchProviderVar]: shippedVar(shipped, webSearchProviderVar) }
      : {}),
    ...modelVarsOf(path, accountId),
  };
};
