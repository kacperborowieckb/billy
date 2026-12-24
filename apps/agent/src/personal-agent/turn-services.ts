import { Data, Effect, Layer, Option, Schema } from "effect";

import { modelReviewerLayer } from "../auto-review/model-reviewer.ts";
import { bindingPagePictures } from "../billy-page/binding-page-pictures.ts";
import { BrowserEngineNameSchema } from "../browser/browser-engine-name.ts";
import { ExcludedSitesSchema } from "../browser/excluded-sites.ts";
import { liveBrowserEngine } from "../browser/live-browser-engine.ts";
import {
  channelEnvFields,
  channelSecretsOf,
  liveChannels,
} from "../channels/live-channels.ts";
import { HttpUrl, NonEmpty } from "../config-values.ts";
import { FileExtractor } from "../file/file-extractor.ts";
import { workersAiTranscribe } from "../file/voice-extractor.ts";
import { mcpHubClient } from "../mcp/mcp-hub-client.ts";
import {
  aiGatewayModelProvider,
  BillingModeSchema,
} from "../model-gateway/ai-gateway.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import { ModelRouteTableSchema } from "../model-gateway/model-routes.ts";
import type { OwnerId } from "../owner-id.ts";
import { bindingPageReader } from "../page-read/binding-page-reader.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import { Redactor } from "../tracing/redactor.ts";
import { bindingWebSearch } from "../web-search/binding-web-search.ts";
import { WebSearchProviderSchema } from "../web-search/web-search.ts";

export class TurnConfigurationInvalid extends Data.TaggedError(
  "TurnConfigurationInvalid"
)<{ readonly names: readonly string[] }> {
  override get message() {
    return `The Worker configuration is missing or invalid for: ${this.names.join(", ")}`;
  }
}

const TurnEnvSchema = Schema.Struct({
  ...channelEnvFields,
  AI_GATEWAY_URL: HttpUrl,
  AI_GATEWAY_ID: NonEmpty,
  AI_GATEWAY_TOKEN: NonEmpty,
  MODEL_ROUTES: ModelRouteTableSchema,
  MODEL_BILLING: BillingModeSchema,
  WEB_SEARCH_PROVIDER: WebSearchProviderSchema,
  BROWSER_ENGINE: BrowserEngineNameSchema,
  BROWSER_EXCLUDED_SITES: ExcludedSitesSchema,
});

export type TurnEnv = typeof TurnEnvSchema.Type;

const invalidNames = (env: Env) => {
  const values: Record<string, unknown> = { ...env };
  return Object.entries(TurnEnvSchema.fields)
    .filter(([name, schema]) =>
      Option.isNone(Schema.decodeUnknownOption(schema)(values[name]))
    )
    .map(([name]) => name);
};

export const decodeTurnEnv = (env: Env) =>
  Schema.decodeUnknownEffect(TurnEnvSchema)(env).pipe(
    Effect.mapError(
      () => new TurnConfigurationInvalid({ names: invalidNames(env) })
    )
  );

const liveModelProvider = (config: TurnEnv, ownerId: OwnerId) =>
  aiGatewayModelProvider(
    {
      url: config.AI_GATEWAY_URL,
      gatewayId: config.AI_GATEWAY_ID,
      routes: config.MODEL_ROUTES,
    },
    {
      token: config.AI_GATEWAY_TOKEN,
      billing: config.MODEL_BILLING,
    },
    ownerId
  );

export const liveModelGateway = (config: TurnEnv, ownerId: OwnerId) =>
  ModelGateway.layer.pipe(Layer.provide(liveModelProvider(config, ownerId)));

export const liveTurnServices = (env: Env, ownerId: OwnerId) =>
  Layer.unwrap(
    Effect.map(decodeTurnEnv(env), (config) =>
      Layer.mergeAll(
        OperatorMetrics.layer(env.OPERATOR_METRICS),
        Redactor.layer([
          ...channelSecretsOf(config, env),
          config.AI_GATEWAY_TOKEN,
          env.OPERATOR_TOKEN,
        ]),
        liveChannels(config, env),
        modelReviewerLayer.pipe(
          Layer.provideMerge(liveModelGateway(config, ownerId))
        ),
        mcpHubClient(env.MCP_HUB, ownerId),
        FileExtractor.layer(workersAiTranscribe(() => env.AI)).pipe(
          Layer.provide(liveModelProvider(config, ownerId))
        ),
        bindingWebSearch(env.AI, {
          gatewayId: config.AI_GATEWAY_ID,
          provider: config.WEB_SEARCH_PROVIDER,
        }),
        bindingPageReader(env.BROWSER),
        bindingPagePictures(env.BROWSER),
        liveBrowserEngine(
          {
            engine: config.BROWSER_ENGINE,
            excludedSites: config.BROWSER_EXCLUDED_SITES,
          },
          env,
          ownerId
        )
      )
    )
  );
