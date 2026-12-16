import { describe, expect, it } from "vitest";

import { textWithinBytes } from "../../src/goal-job/fitted-reads.ts";
import {
  bytesLeftForRead,
  bytesLeftForSearch,
  outputTokensOfCall,
} from "../../src/goal-job/goal-job-money.ts";
import {
  fewestBytesOfRead,
  modelBytesPerToken,
  outputTokensKeptForFinish,
} from "../../src/goal-job/goal-job-values.ts";

const prices = {
  inputUsdPerMillion: 2,
  cachedInputUsdPerMillion: 0.1,
  cacheWriteUsdPerMillion: 4,
  outputUsdPerMillion: 10,
};

const limitUsd = 0.15;

const readCostUsd = 0.007;

const costOf = (inputBytes: number, outputTokens: number) =>
  (inputBytes / modelBytesPerToken / 1_000_000) *
    prices.cacheWriteUsdPerMillion +
  (outputTokens / 1_000_000) * prices.outputUsdPerMillion;

const fixedBytes = 4300;

const pageBytes = 20_500;

const callOutputTokens = 300;

const spentAfter = (spentUsd: number, inputBytes: number) =>
  spentUsd + costOf(inputBytes, callOutputTokens);

describe("the $0.15 of one goal job", () => {
  it("holds one search, one full page, and the answer when no input is cached", () => {
    const beforeSearch = spentAfter(0, fixedBytes);
    const searchBytes = bytesLeftForSearch(
      { limitUsd, spentUsd: beforeSearch, prices },
      { inputBytes: fixedBytes, readCostUsd, pageBytes }
    );
    expect(searchBytes).toBeGreaterThan(5000);

    const inputOfPageCall = fixedBytes + searchBytes;
    const beforePage = spentAfter(beforeSearch + readCostUsd, inputOfPageCall);
    expect(
      bytesLeftForRead(
        { limitUsd, spentUsd: beforePage, prices },
        { inputBytes: inputOfPageCall, readCostUsd }
      )
    ).toBeGreaterThan(pageBytes - fewestBytesOfRead);

    const inputOfAnswer = inputOfPageCall + pageBytes;
    const beforeAnswer = beforePage + readCostUsd;
    const outputTokens =
      outputTokensOfCall(
        { limitUsd, spentUsd: beforeAnswer, prices },
        inputOfAnswer
      ) ?? 0;
    expect(outputTokens).toBeGreaterThan(outputTokensKeptForFinish * 0.8);
    expect(
      beforeAnswer + costOf(inputOfAnswer, outputTokens)
    ).toBeLessThanOrEqual(limitUsd);
  });

  it("gives no call that it cannot pay", () => {
    expect(
      outputTokensOfCall({ limitUsd, spentUsd: 0.145, prices }, 9000)
    ).toBeUndefined();
  });
});

describe("a read of a goal job", () => {
  it("is cut to the bytes that the money allows, and never in a character", () => {
    const cut = textWithinBytes("zażółć gęślą jaźń".repeat(20), 100);
    expect(new TextEncoder().encode(cut).length).toBeLessThanOrEqual(100);
    expect(cut).not.toContain("�");
    expect(textWithinBytes("short", 100)).toBe("short");
  });
});
