import { Effect, Schema } from "effect";
import { experimental_readRawConfig } from "wrangler";

import type { TryModelAccess } from "../../../src/lab/tried-model.ts";
import { BillingModeSchema } from "../../../src/model-gateway/ai-gateway.ts";
import { realModelAccess } from "../../eval/eval-command.ts";
import { startLocalFakes } from "../../local-fakes.ts";
import { configuredModelRoutes } from "../../model-routes-config.ts";
import { wranglerConfigPath } from "../../workspace.ts";

const GatewayVarsSchema = Schema.Struct({
  AI_GATEWAY_ID: Schema.String,
  MODEL_BILLING: BillingModeSchema,
});

const accessWith = (
  isFake: boolean,
  url: string,
  token: string
): TryModelAccess => {
  const { AI_GATEWAY_ID, MODEL_BILLING } = Schema.decodeUnknownSync(
    GatewayVarsSchema
  )(experimental_readRawConfig({ config: wranglerConfigPath }).rawConfig.vars);
  return {
    isFake,
    gateway: { url, token, gatewayId: AI_GATEWAY_ID, billing: MODEL_BILLING },
    routes: configuredModelRoutes(),
  };
};

const fakeModelToken = "local-fake-gateway";

export const tryModelAccessOf = (isRealModel: boolean) =>
  isRealModel
    ? Effect.map(realModelAccess, ({ aiGatewayUrl, aiGatewayToken }) =>
        accessWith(false, aiGatewayUrl, aiGatewayToken)
      )
    : Effect.map(startLocalFakes(), ({ aiGatewayUrl }) =>
        accessWith(true, aiGatewayUrl, fakeModelToken)
      );
