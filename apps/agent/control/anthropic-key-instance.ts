import { randomUUID } from "node:crypto";

import { temporarySecrets } from "./local-worker.ts";
import type { LocalWorkerSecrets } from "./local-worker.ts";

interface FakeModelApis {
  readonly aiGatewayUrl: string;
  readonly anthropicApiUrl: string;
}

const anthropicKeySecrets = (): LocalWorkerSecrets => {
  const { AI_GATEWAY_TOKEN: _gatewayToken, ...secrets } = temporarySecrets();
  return { ...secrets, ANTHROPIC_API_KEY: `local-${randomUUID()}` };
};

const anthropicKeyVars = ({ anthropicApiUrl }: FakeModelApis) => ({
  MODEL_PATH: "anthropic",
  ANTHROPIC_API_URL: anthropicApiUrl,
  AI_GATEWAY_ID: "",
  WEB_SEARCH_PROVIDER: "off",
});

const gatewayVars = ({ aiGatewayUrl }: FakeModelApis) => ({
  AI_GATEWAY_URL: aiGatewayUrl,
});

export const localInstanceOf = (anthropicKey = false) =>
  anthropicKey
    ? { secrets: anthropicKeySecrets(), modelVarsOf: anthropicKeyVars }
    : { secrets: temporarySecrets(), modelVarsOf: gatewayVars };
