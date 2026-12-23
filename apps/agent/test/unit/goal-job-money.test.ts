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
  mostOutputTokensOfCall,
  outputTokensKeptForFinish,
  outputTokensKeptForWatch,
} from "../../src/goal-job/goal-job-values.ts";

const prices = {
  inputUsdPerMillion: 2,
  cachedInputUsdPerMillion: 0.1,
  cacheWriteUsdPerMillion: 4,
  outputUsdPerMillion: 10,
};

const capUsd = 0.15;

const readCostUsd = 0.007;

const dryRunCostUsd = 0.00275;

const jobs = [
  {
    job: "an answer",
    fixedBytes: 4400,
    limitUsd: capUsd,
    outputTokensKept: outputTokensKeptForFinish,
    afterAnswerUsd: 0,
  },
  {
    job: "an answer and a suggested watch with its dry run",
    fixedBytes: 6000,
    limitUsd: capUsd - dryRunCostUsd,
    outputTokensKept: outputTokensKeptForFinish + outputTokensKeptForWatch,
    afterAnswerUsd: dryRunCostUsd,
  },
];

const costOf = (inputBytes: number, outputTokens: number) =>
  (inputBytes / modelBytesPerToken / 1_000_000) *
    prices.cacheWriteUsdPerMillion +
  (outputTokens / 1_000_000) * prices.outputUsdPerMillion;

const pageBytes = 20_500;

const callOutputTokens = 300;

const spentAfter = (spentUsd: number, inputBytes: number) =>
  spentUsd + costOf(inputBytes, callOutputTokens);

describe("the $0.15 of one goal job", () => {
  it.each(jobs)(
    "holds one search, one full page, and $job when no input is cached",
    ({ fixedBytes, limitUsd, outputTokensKept, afterAnswerUsd }) => {
      const beforeSearch = spentAfter(0, fixedBytes);
      const searchBytes = bytesLeftForSearch(
        { limitUsd, outputTokensKept, spentUsd: beforeSearch, prices },
        { inputBytes: fixedBytes, readCostUsd, pageBytes }
      );
      expect(searchBytes).toBeGreaterThan(5000);

      const inputOfPageCall = fixedBytes + searchBytes;
      const beforePage = spentAfter(
        beforeSearch + readCostUsd,
        inputOfPageCall
      );
      expect(
        bytesLeftForRead(
          { limitUsd, outputTokensKept, spentUsd: beforePage, prices },
          { inputBytes: inputOfPageCall, readCostUsd }
        )
      ).toBeGreaterThan(pageBytes - fewestBytesOfRead);

      const inputOfAnswer = inputOfPageCall + pageBytes;
      const beforeAnswer = beforePage + readCostUsd;
      const outputTokens =
        outputTokensOfCall(
          { limitUsd, outputTokensKept, spentUsd: beforeAnswer, prices },
          inputOfAnswer
        ) ?? 0;
      expect(outputTokens).toBeGreaterThan(outputTokensKept * 0.8);
      expect(
        beforeAnswer + costOf(inputOfAnswer, outputTokens) + afterAnswerUsd
      ).toBeLessThanOrEqual(capUsd);
    }
  );

  it("gives no call that it cannot pay", () => {
    expect(
      outputTokensOfCall(
        {
          limitUsd: capUsd,
          outputTokensKept: outputTokensKeptForFinish,
          spentUsd: 0.145,
          prices,
        },
        9000
      )
    ).toBeUndefined();
  });

  describe("on a model with low prices and a higher long prompt price", () => {
    const longPrompt = {
      aboveInputTokens: 100_000,
      inputUsdPerMillion: 0.5,
      cachedInputUsdPerMillion: 0.05,
      cacheWriteUsdPerMillion: 1,
      outputUsdPerMillion: 2.5,
    };
    const money = {
      limitUsd: capUsd,
      outputTokensKept: outputTokensKeptForFinish,
      spentUsd: 0,
      prices: {
        inputUsdPerMillion: 0.1,
        cachedInputUsdPerMillion: 0.01,
        cacheWriteUsdPerMillion: 0.2,
        outputUsdPerMillion: 0.5,
        longPrompt,
      },
    };

    it("asks for no more output than one call may have", () => {
      expect(outputTokensOfCall(money, 4400)).toBe(mostOutputTokensOfCall);
    });

    it("pays the largest read at the long prompt price", () => {
      const inputBytes = 4400;
      const promptTokens =
        (inputBytes + bytesLeftForRead(money, { inputBytes, readCostUsd })) /
        modelBytesPerToken;

      expect(promptTokens).toBeGreaterThan(longPrompt.aboveInputTokens);
      expect(
        readCostUsd +
          (promptTokens * longPrompt.cacheWriteUsdPerMillion +
            outputTokensKeptForFinish * longPrompt.outputUsdPerMillion) /
            1_000_000
      ).toBeLessThanOrEqual(capUsd);
    });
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
