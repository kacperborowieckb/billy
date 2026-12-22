import type { LanguageModelMiddleware } from "ai";

type ProviderOptions = Parameters<
  NonNullable<LanguageModelMiddleware["transformParams"]>
>[0]["params"]["providerOptions"];

const optionsKey = "modelGateway";

export const messagesReadOnce = {
  [optionsKey]: { messagesReadOnce: true },
} satisfies ProviderOptions;

export const areMessagesReadOnce = (options: ProviderOptions) =>
  options?.[optionsKey]?.["messagesReadOnce"] === true;
