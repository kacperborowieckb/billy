import type { LanguageModelUsage } from "ai";
import { Schema } from "effect";

const UsdPerMillionTokensSchema = Schema.Number.pipe(
  Schema.check(Schema.isGreaterThanOrEqualTo(0))
);

const TokenPricesSchema = Schema.Struct({
  inputUsdPerMillion: UsdPerMillionTokensSchema,
  cachedInputUsdPerMillion: UsdPerMillionTokensSchema,
  cacheWriteUsdPerMillion: UsdPerMillionTokensSchema,
  outputUsdPerMillion: UsdPerMillionTokensSchema,
});

export const ModelPricesSchema = Schema.Struct({
  ...TokenPricesSchema.fields,
  longPrompt: Schema.optionalKey(
    Schema.Struct({
      aboveInputTokens: Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0))),
      ...TokenPricesSchema.fields,
    })
  ),
});

export type ModelPrices = typeof ModelPricesSchema.Type;

const tokensPerMillion = 1_000_000;

export const costUsdOf = (
  prices: ModelPrices,
  usage: LanguageModelUsage
): number | undefined => {
  const { inputTokens, outputTokens } = usage;
  if (
    inputTokens === undefined ||
    outputTokens === undefined ||
    inputTokens + outputTokens === 0
  ) {
    return undefined;
  }
  const { cacheReadTokens = 0, cacheWriteTokens = 0 } = usage.inputTokenDetails;
  const applicable =
    prices.longPrompt !== undefined &&
    inputTokens > prices.longPrompt.aboveInputTokens
      ? prices.longPrompt
      : prices;
  const uncachedTokens = inputTokens - cacheReadTokens - cacheWriteTokens;
  return (
    (uncachedTokens * applicable.inputUsdPerMillion +
      cacheReadTokens * applicable.cachedInputUsdPerMillion +
      cacheWriteTokens * applicable.cacheWriteUsdPerMillion +
      outputTokens * applicable.outputUsdPerMillion) /
    tokensPerMillion
  );
};
