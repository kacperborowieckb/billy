import { createAnthropic } from "@ai-sdk/anthropic";
import { Layer } from "effect";

import { anthropicMessagesModel } from "./anthropic-messages-model.ts";
import { ModelProvider } from "./model-provider.ts";
import type { ResolvedRoute } from "./model-provider.ts";
import { routeOf, supportsToolReferences } from "./model-routes.ts";
import type { ClaudeRouteTable } from "./model-routes.ts";

export interface AnthropicApiConfig {
  readonly url: string;
  readonly key: string;
  readonly routes: ClaudeRouteTable;
  readonly fetch?: typeof fetch;
}

export const anthropicApiModelIdOf = (routeModel: string) =>
  routeModel.replace(/^anthropic\//u, "").replaceAll(".", "-");

export const anthropicApiModelProvider = ({
  url,
  key,
  routes,
  fetch,
}: AnthropicApiConfig) => {
  const provider = createAnthropic({
    baseURL: url,
    authToken: key,
    ...(fetch === undefined ? {} : { fetch }),
  });
  return Layer.succeed(ModelProvider, {
    route: (task): ResolvedRoute => {
      const route = routeOf(routes, task);
      return {
        reasoningEffort: route.reasoningEffort,
        prices: route.prices,
        supportsToolReferences: supportsToolReferences(route),
        model: anthropicMessagesModel(
          provider.languageModel(anthropicApiModelIdOf(route.model)),
          route
        ),
      };
    },
  });
};
