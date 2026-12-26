import { defaultSettingsMiddleware, wrapLanguageModel } from "ai";

import { anthropicCachedMessages } from "./anthropic-cached-messages.ts";
import { anthropicCachedSystemText } from "./anthropic-cached-system-text.ts";
import { anthropicToolCallIds } from "./anthropic-tool-call-ids.ts";
import { anthropicToolReferences } from "./anthropic-tool-references.ts";
import type { ResolvedRoute } from "./model-provider.ts";
import type { AnthropicRoute } from "./model-routes.ts";

export const anthropicDefaultMaxOutputTokens = 16_000;

export const anthropicMessagesModel = (
  model: ResolvedRoute["model"],
  { model: modelId, reasoningEffort }: AnthropicRoute
) =>
  wrapLanguageModel({
    model,
    modelId,
    middleware: [
      anthropicToolReferences,
      anthropicToolCallIds,
      anthropicCachedSystemText,
      anthropicCachedMessages,
      defaultSettingsMiddleware({
        settings: {
          maxOutputTokens: anthropicDefaultMaxOutputTokens,
          providerOptions: {
            anthropic: { effort: reasoningEffort },
          },
        },
      }),
    ],
  });
