import { Schema } from "effect";

import { HttpUrl, NonEmpty } from "../config-values.ts";
import type { OwnerId } from "../owner-id.ts";
import { aiGatewayModelProvider, BillingModeSchema } from "./ai-gateway.ts";
import { anthropicApiModelProvider } from "./anthropic-api.ts";
import {
  ClaudeRouteTableSchema,
  ModelRouteTableSchema,
} from "./model-routes.ts";

export const modelPathVar = "MODEL_PATH";

export const modelPaths = ["ai-gateway", "anthropic"] as const;

export type ModelPath = (typeof modelPaths)[number];

const AiGatewayAccessSchema = Schema.Struct({
  MODEL_PATH: Schema.Literal("ai-gateway"),
  AI_GATEWAY_URL: HttpUrl,
  AI_GATEWAY_ID: NonEmpty,
  AI_GATEWAY_TOKEN: NonEmpty,
  MODEL_BILLING: BillingModeSchema,
  MODEL_ROUTES: ModelRouteTableSchema,
});

const AnthropicAccessSchema = Schema.Struct({
  MODEL_PATH: Schema.Literal("anthropic"),
  ANTHROPIC_API_URL: HttpUrl,
  ANTHROPIC_API_KEY: NonEmpty,
  MODEL_ROUTES: ClaudeRouteTableSchema,
});

export const ModelAccessSchema = Schema.Union([
  AiGatewayAccessSchema,
  AnthropicAccessSchema,
]);

export type ModelAccess = typeof ModelAccessSchema.Type;

const accessFieldsByPath: Readonly<
  Record<ModelPath, Readonly<Record<string, Schema.Decoder<unknown>>>>
> = {
  "ai-gateway": AiGatewayAccessSchema.fields,
  anthropic: AnthropicAccessSchema.fields,
};

export const modelAccessFieldsOf = (path: unknown) =>
  Schema.is(Schema.Literals(modelPaths))(path)
    ? accessFieldsByPath[path]
    : { MODEL_PATH: Schema.Literals(modelPaths) };

export const modelSecretNameOf = {
  "ai-gateway": "AI_GATEWAY_TOKEN",
  anthropic: "ANTHROPIC_API_KEY",
} as const satisfies Record<ModelPath, string>;

type ModelSecretName = (typeof modelSecretNameOf)[ModelPath];

export const modelSecretsOf = (
  secrets: Readonly<Partial<Record<ModelSecretName, string | undefined>>>
) => modelPaths.map((path) => secrets[modelSecretNameOf[path]] ?? "");

export const modelProviderOf = (
  access: ModelAccess,
  ownerId: OwnerId,
  transport: { readonly fetch?: typeof fetch } = {}
) =>
  access.MODEL_PATH === "anthropic"
    ? anthropicApiModelProvider({
        url: access.ANTHROPIC_API_URL,
        key: access.ANTHROPIC_API_KEY,
        routes: access.MODEL_ROUTES,
        ...transport,
      })
    : aiGatewayModelProvider(
        {
          url: access.AI_GATEWAY_URL,
          gatewayId: access.AI_GATEWAY_ID,
          routes: access.MODEL_ROUTES,
          ...transport,
        },
        { token: access.AI_GATEWAY_TOKEN, billing: access.MODEL_BILLING },
        ownerId
      );
