import { loadToolsToolName } from "../deferred-tools/load-tools-names.ts";
import { anthropicDefaultMaxOutputTokens } from "../model-gateway/anthropic-messages-model.ts";
import { estimatedTokensOf } from "../model-gateway/estimated-tokens.ts";
import { costUsdOf } from "../model-gateway/model-prices.ts";
import type { ModelPrices } from "../model-gateway/model-prices.ts";
import type { Moment } from "./lab-run-schema.ts";
import { sentMessagesOf } from "./sent-messages.ts";

const callsWithToolLoads = 3;

export const highestCallsOf = ({ toolDefinitions }: Moment) =>
  (toolDefinitions.content ?? []).some(({ name }) => name === loadToolsToolName)
    ? callsWithToolLoads
    : 1;

const costOfCall = (
  prices: ModelPrices,
  inputTokens: number,
  cacheWriteTokens: number
) =>
  costUsdOf(prices, {
    inputTokens,
    inputTokenDetails: {
      noCacheTokens: inputTokens - cacheWriteTokens,
      cacheReadTokens: 0,
      cacheWriteTokens,
    },
    outputTokens: anthropicDefaultMaxOutputTokens,
    outputTokenDetails: {
      textTokens: anthropicDefaultMaxOutputTokens,
      reasoningTokens: 0,
    },
    totalTokens: inputTokens + anthropicDefaultMaxOutputTokens,
  }) ?? 0;

export const highestRunCostOf = (moment: Moment, prices: ModelPrices) => {
  const firstInputTokens = estimatedTokensOf(
    JSON.stringify([
      moment.system.content,
      moment.toolDefinitions.content,
      sentMessagesOf(moment),
    ])
  );
  return Array.from({ length: highestCallsOf(moment) }, (_, earlierCalls) => {
    const inputTokens =
      firstInputTokens + earlierCalls * anthropicDefaultMaxOutputTokens;
    return Math.max(
      costOfCall(prices, inputTokens, 0),
      costOfCall(prices, inputTokens, inputTokens)
    );
  }).reduce((total, cost) => total + cost, 0);
};
