import type { ModelPrices } from "../model-gateway/model-prices.ts";
import {
  fewestBytesOfRead,
  fewestOutputTokensOfCall,
  modelBytesPerToken,
  mostOutputTokensOfCall,
} from "./goal-job-values.ts";

const tokensPerMillion = 1_000_000;

export interface GoalJobMoney {
  readonly limitUsd: number;
  readonly spentUsd: number;
  readonly prices: ModelPrices;
  readonly outputTokensKept: number;
}

export const bytesOfText = (text: string) =>
  new TextEncoder().encode(text).length;

export const modelBytesOf = (value: unknown) =>
  bytesOfText(
    typeof value === "string" ? value : (JSON.stringify(value) ?? "")
  );

const usdPerInputByte = ({ longPrompt, ...prices }: ModelPrices) =>
  Math.max(
    prices.inputUsdPerMillion,
    prices.cacheWriteUsdPerMillion,
    longPrompt?.inputUsdPerMillion ?? 0,
    longPrompt?.cacheWriteUsdPerMillion ?? 0
  ) /
  tokensPerMillion /
  modelBytesPerToken;

const usdPerOutputToken = ({ longPrompt, outputUsdPerMillion }: ModelPrices) =>
  Math.max(outputUsdPerMillion, longPrompt?.outputUsdPerMillion ?? 0) /
  tokensPerMillion;

const leftUsd = ({ limitUsd, spentUsd }: GoalJobMoney) =>
  Math.max(0, limitUsd - spentUsd);

export const bytesLeftForRead = (
  money: GoalJobMoney,
  {
    inputBytes,
    readCostUsd,
  }: { readonly inputBytes: number; readonly readCostUsd: number }
) =>
  Math.floor(
    (leftUsd(money) -
      readCostUsd -
      money.outputTokensKept * usdPerOutputToken(money.prices)) /
      usdPerInputByte(money.prices)
  ) - inputBytes;

export const bytesLeftForSearch = (
  money: GoalJobMoney,
  {
    inputBytes,
    readCostUsd,
    pageBytes,
  }: {
    readonly inputBytes: number;
    readonly readCostUsd: number;
    readonly pageBytes: number;
  }
) => {
  const bytesLeft = bytesLeftForRead(money, { inputBytes, readCostUsd });
  const bytesForSearchAndPage =
    bytesLeft - inputBytes - readCostUsd / usdPerInputByte(money.prices);
  const besidesOnePage = Math.floor((bytesForSearchAndPage - pageBytes) / 2);
  return Math.min(bytesLeft, Math.max(fewestBytesOfRead, besidesOnePage));
};

const outputTokensLeft = (money: GoalJobMoney, inputBytes: number) =>
  Math.floor(
    (leftUsd(money) - inputBytes * usdPerInputByte(money.prices)) /
      usdPerOutputToken(money.prices)
  );

export const outputTokensOfCall = (
  money: GoalJobMoney,
  inputBytes: number
): number | undefined => {
  const left = outputTokensLeft(money, inputBytes);
  if (left < fewestOutputTokensOfCall) {
    return undefined;
  }
  return Math.min(
    mostOutputTokensOfCall,
    left >= 2 * money.outputTokensKept ? left - money.outputTokensKept : left
  );
};
