import { Effect } from "effect";

import { localInstanceOf } from "./anthropic-key-instance.ts";
import { realModelAccess } from "./eval/eval-command.ts";
import {
  laterMessageTimeout,
  laterRealModelMessageTimeout,
} from "./later-reply.ts";
import { temporarySecrets } from "./local-worker.ts";

const realModelInstance = Effect.map(
  realModelAccess,
  ({ aiGatewayUrl, aiGatewayToken }) => ({
    secrets: { ...temporarySecrets(), AI_GATEWAY_TOKEN: aiGatewayToken },
    modelVarsOf: () => ({ AI_GATEWAY_URL: aiGatewayUrl }),
    modelName: "real model",
    replyTimeout: "3 minutes" as const,
    laterTimeout: laterRealModelMessageTimeout,
  })
);

export const requestInstanceOf = (
  realModel: boolean | undefined,
  anthropicKey: boolean | undefined
) =>
  realModel === true
    ? realModelInstance
    : Effect.succeed({
        ...localInstanceOf(anthropicKey),
        modelName: "fake model",
        replyTimeout: "30 seconds" as const,
        laterTimeout: laterMessageTimeout,
      });
