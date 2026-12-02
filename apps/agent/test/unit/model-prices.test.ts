import type { LanguageModelUsage } from "ai";
import { describe, expect, it } from "vitest";

import { costUsdOf } from "../../src/model-gateway/model-prices.ts";
import type { ModelPrices } from "../../src/model-gateway/model-prices.ts";
import { sumUsage } from "../../src/model-gateway/usage-ledger.ts";

const prices: ModelPrices = {
  inputUsdPerMillion: 2,
  cachedInputUsdPerMillion: 0.1,
  cacheWriteUsdPerMillion: 4,
  outputUsdPerMillion: 10,
};

interface Tokens {
  readonly input: number | undefined;
  readonly output: number | undefined;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
}

const usageOf = ({
  input,
  output,
  cacheRead,
  cacheWrite,
}: Tokens): LanguageModelUsage => ({
  inputTokens: input,
  inputTokenDetails: {
    noCacheTokens: undefined,
    cacheReadTokens: cacheRead,
    cacheWriteTokens: cacheWrite,
  },
  outputTokens: output,
  outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
  totalTokens: undefined,
});

describe("the cost of a model call from its tokens", () => {
  it("prices input, cached input, cache write, and output tokens apart", () => {
    expect(
      costUsdOf(
        prices,
        usageOf({ input: 1000, output: 50, cacheRead: 800, cacheWrite: 100 })
      )
    ).toBeCloseTo(1.18e-3, 10);
  });

  it("prices all input tokens at the input price when none is cached", () => {
    expect(costUsdOf(prices, usageOf({ input: 1_000_000, output: 0 }))).toBe(2);
  });

  it("has no cost when the provider reports no input or output tokens", () => {
    expect(
      costUsdOf(prices, usageOf({ input: undefined, output: 5 }))
    ).toBeUndefined();
    expect(
      costUsdOf(prices, usageOf({ input: 5, output: undefined }))
    ).toBeUndefined();
  });

  it("has no cost when the provider reports zero input and output tokens", () => {
    expect(costUsdOf(prices, usageOf({ input: 0, output: 0 }))).toBeUndefined();
  });

  it("uses the long prompt prices when the prompt is over the limit, cached tokens included", () => {
    const withLongPrompt: ModelPrices = {
      ...prices,
      longPrompt: {
        aboveInputTokens: 100_000,
        inputUsdPerMillion: 10,
        cachedInputUsdPerMillion: 1,
        cacheWriteUsdPerMillion: 20,
        outputUsdPerMillion: 50,
      },
    };

    expect(
      costUsdOf(withLongPrompt, usageOf({ input: 100_000, output: 0 }))
    ).toBeCloseTo(0.2, 10);
    expect(
      costUsdOf(
        withLongPrompt,
        usageOf({ input: 100_001, output: 0, cacheRead: 100_000 })
      )
    ).toBeCloseTo(1.0001e-1, 4);
  });
});

const step = (costUsd: number | undefined) => ({
  inputTokens: 1,
  outputTokens: 1,
  cachedInputTokens: undefined,
  costUsd,
});

describe("the cost of a Turn from its steps", () => {
  it("is the sum when every step has a cost", () => {
    expect(sumUsage([step(1), step(2)]).costUsd).toBe(3);
  });

  it("is unknown when one step has no cost", () => {
    expect(sumUsage([step(1), step(undefined)]).costUsd).toBeUndefined();
  });
});
