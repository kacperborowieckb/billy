import type { LanguageModelMiddleware } from "ai";

export const anthropicCacheControl = { type: "ephemeral", ttl: "1h" } as const;

export const anthropicCachedSystemText: LanguageModelMiddleware = {
  transformParams: ({ params }) => {
    const lastSystemIndex = params.prompt.findLastIndex(
      ({ role }) => role === "system"
    );
    return Promise.resolve({
      ...params,
      prompt: params.prompt.map((message, index) =>
        index === lastSystemIndex
          ? {
              ...message,
              providerOptions: {
                ...message.providerOptions,
                anthropic: {
                  ...message.providerOptions?.anthropic,
                  cacheControl: anthropicCacheControl,
                },
              },
            }
          : message
      ),
    });
  },
};
