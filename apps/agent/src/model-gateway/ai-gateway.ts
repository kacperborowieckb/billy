import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { defaultSettingsMiddleware, wrapLanguageModel } from "ai";
import { Effect, Layer, Schema } from "effect";

import type { OwnerId } from "../owner-id.ts";
import { sha256Hex } from "../sha256-hex.ts";
import {
  anthropicCacheControl,
  anthropicCachedSystemText,
} from "./anthropic-cached-system-text.ts";
import { anthropicToolCallIds } from "./anthropic-tool-call-ids.ts";
import { anthropicToolReferences } from "./anthropic-tool-references.ts";
import { ModelProvider } from "./model-provider.ts";
import type { ResolvedRoute } from "./model-provider.ts";
import { routeOf, supportsToolReferences } from "./model-routes.ts";
import type { AnthropicRoute, ModelRouteTable } from "./model-routes.ts";

export interface AiGatewayConfig {
  readonly url: string;
  readonly gatewayId: string;
  readonly routes: ModelRouteTable;
  readonly fetch?: typeof fetch;
}

export const BillingModeSchema = Schema.Literals(["unified-billing", "byok"]);

export type BillingMode = typeof BillingModeSchema.Type;

export interface ModelCredentials {
  readonly token: string;
  readonly billing: BillingMode;
}

const openAiProviderName = "cloudflare-ai-gateway";

export const anthropicDefaultMaxOutputTokens = 16_000;

const billingHeaders = (billing: BillingMode): Record<string, string> =>
  billing === "byok" ? { "cf-aig-no-wholesale": "true" } : {};

export const sessionAffinityOf = (ownerId: OwnerId) =>
  sha256Hex(`session-affinity:${ownerId}`);

export interface OwnerSession {
  readonly ownerId: OwnerId;
  readonly sessionAffinity: string;
}

export const aiGatewayHeaders = (
  gatewayId: string,
  credentials: ModelCredentials,
  { ownerId, sessionAffinity }: OwnerSession
): Record<string, string> => ({
  "cf-aig-gateway-id": gatewayId,
  "cf-aig-metadata": JSON.stringify({ ownerId }),
  "cf-aig-collect-log-payload": "false",
  "cf-aig-skip-cache": "true",
  "x-session-affinity": sessionAffinity,
  ...billingHeaders(credentials.billing),
});

interface GatewayConnection {
  readonly config: AiGatewayConfig;
  readonly credentials: ModelCredentials;
  readonly headers: Record<string, string>;
}

const fetchOption = (config: AiGatewayConfig) =>
  config.fetch === undefined ? {} : { fetch: config.fetch };

const openAiFormatModels = ({
  config,
  credentials,
  headers,
}: GatewayConnection) => {
  const provider = createOpenAICompatible({
    name: openAiProviderName,
    baseURL: config.url,
    apiKey: credentials.token,
    headers,
    includeUsage: true,
    ...fetchOption(config),
  });
  return (model: string, reasoningEffort: ResolvedRoute["reasoningEffort"]) =>
    wrapLanguageModel({
      model: provider.chatModel(model),
      middleware: defaultSettingsMiddleware({
        settings: {
          providerOptions: { [openAiProviderName]: { reasoningEffort } },
        },
      }),
    });
};

const anthropicFormatModels = ({
  config,
  credentials,
  headers,
}: GatewayConnection) => {
  const provider = createAnthropic({
    baseURL: config.url,
    authToken: credentials.token,
    headers,
    ...fetchOption(config),
  });
  return ({ model, reasoningEffort }: AnthropicRoute) =>
    wrapLanguageModel({
      model: provider.languageModel(model),
      middleware: [
        anthropicToolReferences,
        anthropicToolCallIds,
        anthropicCachedSystemText,
        defaultSettingsMiddleware({
          settings: {
            maxOutputTokens: anthropicDefaultMaxOutputTokens,
            providerOptions: {
              anthropic: {
                effort: reasoningEffort,
                cacheControl: anthropicCacheControl,
              },
            },
          },
        }),
      ],
    });
};

export const aiGatewayModelProvider = (
  config: AiGatewayConfig,
  credentials: ModelCredentials,
  ownerId: OwnerId
) =>
  Layer.effect(
    ModelProvider,
    Effect.map(sessionAffinityOf(ownerId), (sessionAffinity) => {
      const connection: GatewayConnection = {
        config,
        credentials,
        headers: aiGatewayHeaders(config.gatewayId, credentials, {
          ownerId,
          sessionAffinity,
        }),
      };
      const openAiModelOf = openAiFormatModels(connection);
      const anthropicModelOf = anthropicFormatModels(connection);
      return {
        route: (task): ResolvedRoute => {
          const route = routeOf(config.routes, task);
          return {
            reasoningEffort: route.reasoningEffort,
            prices: route.prices,
            supportsToolReferences: supportsToolReferences(route),
            model:
              route.format === "anthropic"
                ? anthropicModelOf(route)
                : openAiModelOf(route.model, route.reasoningEffort),
          };
        },
      };
    })
  );
