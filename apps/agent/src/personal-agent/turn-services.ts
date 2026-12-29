import { Data, Effect, Layer, Option, Schema } from "effect";

import { modelReviewerLayer } from "../auto-review/model-reviewer.ts";
import { bindingPagePictures } from "../billy-page/binding-page-pictures.ts";
import { BrowserEngineNameSchema } from "../browser/browser-engine-name.ts";
import { ExcludedSitesSchema } from "../browser/excluded-sites.ts";
import { FormSendsSchema } from "../browser/form-sends.ts";
import { liveBrowserEngine } from "../browser/live-browser-engine.ts";
import {
  channelEnvFields,
  channelSecretsOf,
  liveChannels,
} from "../channels/live-channels.ts";
import { NonEmpty } from "../config-values.ts";
import { FileExtractor } from "../file/file-extractor.ts";
import { workersAiTranscribe } from "../file/voice-extractor.ts";
import { mcpHubClient } from "../mcp/mcp-hub-client.ts";
import {
  ModelAccessSchema,
  modelAccessFieldsOf,
  modelProviderOf,
  modelSecretsOf,
} from "../model-gateway/model-access.ts";
import type { ModelAccess } from "../model-gateway/model-access.ts";
import { ModelGateway } from "../model-gateway/model-gateway.ts";
import type { OwnerId } from "../owner-id.ts";
import { bindingPageReader } from "../page-read/binding-page-reader.ts";
import { modelCallKeeperLayer } from "../tracing/model-call-traces.ts";
import { OperatorMetrics } from "../tracing/operator-metrics.ts";
import { Redactor } from "../tracing/redactor.ts";
import { bindingWebSearch } from "../web-search/binding-web-search.ts";
import { noWebSearch, webSearchOff } from "../web-search/web-search.ts";
import { webSearchProviders } from "./storage-values.ts";

export class TurnConfigurationInvalid extends Data.TaggedError(
  "TurnConfigurationInvalid"
)<{ readonly names: readonly string[] }> {
  override get message() {
    return `The Worker configuration is missing or invalid for: ${this.names.join(", ")}`;
  }
}

const CommonEnvSchema = Schema.Struct({
  ...channelEnvFields,
  BROWSER_ENGINE: BrowserEngineNameSchema,
  BROWSER_EXCLUDED_SITES: ExcludedSitesSchema,
  BROWSER_FORM_SENDS: FormSendsSchema,
});

const WebSearchOffEnvSchema = Schema.Struct({
  WEB_SEARCH_PROVIDER: Schema.Literal(webSearchOff),
});

const WebSearchOnEnvSchema = Schema.Struct({
  WEB_SEARCH_PROVIDER: Schema.Literals(webSearchProviders),
  AI_GATEWAY_ID: NonEmpty,
});

const WebSearchEnvSchema = Schema.Union([
  WebSearchOffEnvSchema,
  WebSearchOnEnvSchema,
]);

export interface TurnEnv {
  readonly common: typeof CommonEnvSchema.Type;
  readonly modelAccess: ModelAccess;
  readonly webSearch: typeof WebSearchEnvSchema.Type;
}

const fieldsInUse = ({
  MODEL_PATH: modelPath,
  WEB_SEARCH_PROVIDER: webSearch,
}: Record<string, unknown>) => ({
  ...CommonEnvSchema.fields,
  ...modelAccessFieldsOf(modelPath),
  ...(webSearch === webSearchOff ? WebSearchOffEnvSchema : WebSearchOnEnvSchema)
    .fields,
});

const invalidNames = (env: Env) => {
  const values: Record<string, unknown> = { ...env };
  return Object.entries(fieldsInUse(values))
    .filter(([name, schema]) =>
      Option.isNone(Schema.decodeUnknownOption(schema)(values[name]))
    )
    .map(([name]) => name);
};

export const decodeTurnEnv = (
  env: Env
): Effect.Effect<TurnEnv, TurnConfigurationInvalid> =>
  Effect.all({
    common: Schema.decodeUnknownEffect(CommonEnvSchema)(env),
    modelAccess: Schema.decodeUnknownEffect(ModelAccessSchema)(env),
    webSearch: Schema.decodeUnknownEffect(WebSearchEnvSchema)(env),
  }).pipe(
    Effect.mapError(
      () => new TurnConfigurationInvalid({ names: invalidNames(env) })
    )
  );

const liveWebSearch = (env: Env, config: TurnEnv["webSearch"]) =>
  config.WEB_SEARCH_PROVIDER === webSearchOff
    ? noWebSearch
    : bindingWebSearch(env.AI, {
        gatewayId: config.AI_GATEWAY_ID,
        provider: config.WEB_SEARCH_PROVIDER,
      });

export const liveModelGateway = ({ modelAccess }: TurnEnv, ownerId: OwnerId) =>
  ModelGateway.layer.pipe(Layer.provide(modelProviderOf(modelAccess, ownerId)));

export const liveTurnServices = (env: Env, ownerId: OwnerId) =>
  Layer.unwrap(
    Effect.map(decodeTurnEnv(env), (config) => {
      const redactor = Redactor.layer([
        ...channelSecretsOf(config.common, env),
        ...modelSecretsOf(env),
        env.OPERATOR_TOKEN,
      ]);
      const keeper = modelCallKeeperLayer.pipe(Layer.provide(redactor));
      return Layer.mergeAll(
        OperatorMetrics.layer(env.OPERATOR_METRICS),
        redactor,
        liveChannels(config.common, env),
        modelReviewerLayer.pipe(
          Layer.provideMerge(liveModelGateway(config, ownerId)),
          Layer.provide(keeper)
        ),
        mcpHubClient(env.MCP_HUB, ownerId),
        FileExtractor.layer(workersAiTranscribe(() => env.AI)).pipe(
          Layer.provide(modelProviderOf(config.modelAccess, ownerId)),
          Layer.provide(keeper)
        ),
        liveWebSearch(env, config.webSearch),
        bindingPageReader(env.BROWSER),
        bindingPagePictures(env.BROWSER),
        liveBrowserEngine(
          {
            engine: config.common.BROWSER_ENGINE,
            excludedSites: config.common.BROWSER_EXCLUDED_SITES,
            formSends: config.common.BROWSER_FORM_SENDS,
          },
          env,
          ownerId
        )
      );
    })
  );
