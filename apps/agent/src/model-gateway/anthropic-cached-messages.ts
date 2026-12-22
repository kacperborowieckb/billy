import type { LanguageModelMiddleware } from "ai";

import { anthropicCacheControl } from "./anthropic-cached-system-text.ts";
import { areMessagesReadOnce } from "./messages-read-once.ts";

export const anthropicCachedMessages: LanguageModelMiddleware = {
  transformParams: ({ params }) =>
    Promise.resolve(
      areMessagesReadOnce(params.providerOptions)
        ? params
        : {
            ...params,
            providerOptions: {
              ...params.providerOptions,
              anthropic: {
                ...params.providerOptions?.["anthropic"],
                cacheControl: anthropicCacheControl,
              },
            },
          }
    ),
};
