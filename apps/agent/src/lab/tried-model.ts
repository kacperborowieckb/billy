import { Result, Schema } from "effect";

import {
  aiGatewayModelProvider,
  BillingModeSchema,
} from "../model-gateway/ai-gateway.ts";
import { ModelRouteTableSchema } from "../model-gateway/model-routes.ts";
import type {
  ModelRoute,
  ModelRouteTable,
} from "../model-gateway/model-routes.ts";
import { OwnerIdSchema } from "../owner-id.ts";
import type { Moment } from "./lab-run-schema.ts";
import type { NamedModel } from "./try-schema.ts";

export const GatewayAccessSchema = Schema.Struct({
  url: Schema.String,
  token: Schema.String,
  gatewayId: Schema.String,
  billing: BillingModeSchema,
});

type GatewayAccess = typeof GatewayAccessSchema.Type;

export interface TryModelAccess {
  readonly isFake: boolean;
  readonly gateway: GatewayAccess;
  readonly routes: ModelRouteTable;
}

export const configuredRoutesOf = ({
  primary,
  secondary,
  reviewer,
}: ModelRouteTable): readonly ModelRoute[] => [primary, secondary, reviewer];

const cachedInputPriceShare = 0.1;
const cacheWritePriceShare = 2;

const namedRouteOf = ({
  id,
  inputUsdPerMillion,
  outputUsdPerMillion,
}: NamedModel) => ({
  format: id.startsWith("anthropic/") ? "anthropic" : "openai",
  model: id,
  reasoningEffort: "medium",
  prices: {
    inputUsdPerMillion,
    outputUsdPerMillion,
    cachedInputUsdPerMillion: inputUsdPerMillion * cachedInputPriceShare,
    cacheWriteUsdPerMillion: inputUsdPerMillion * cacheWritePriceShare,
  },
});

const decodeRouteTable = Schema.decodeUnknownResult(ModelRouteTableSchema);

export const routeTableOfMoment = (
  { modelId, reasoningEffort }: Moment,
  routes: ModelRouteTable,
  namedModels: readonly NamedModel[]
): Result.Result<ModelRouteTable, string> => {
  const named = namedModels.find(({ id }) => id === modelId);
  const route =
    configuredRoutesOf(routes).find(({ model }) => model === modelId) ??
    (named === undefined ? undefined : namedRouteOf(named));
  if (route === undefined) {
    return Result.fail(
      `The checkout has no route for the model ${modelId}. Add it under "Another model" with its prices.`
    );
  }
  const tried = {
    ...route,
    reasoningEffort: reasoningEffort ?? route.reasoningEffort,
  };
  return decodeRouteTable({
    primary: tried,
    secondary: tried,
    reviewer: tried,
    tasks: routes.tasks,
  }).pipe(
    Result.mapError(
      () =>
        `The model ${modelId} does not take the reasoning effort ${tried.reasoningEffort}.`
    )
  );
};

const ownerOfTries = OwnerIdSchema.make("billy-lab");

export const triedModelProvider = (
  { url, token, gatewayId, billing }: GatewayAccess,
  routes: ModelRouteTable
) =>
  aiGatewayModelProvider(
    { url, gatewayId, routes },
    { token, billing },
    ownerOfTries
  );
