import { generateText } from "ai";
import { Duration, Effect } from "effect";

import { costUsdOf } from "../model-gateway/model-prices.ts";
import type { ResolvedRoute } from "../model-gateway/model-provider.ts";
import type { Usage } from "../model-gateway/usage-ledger.ts";
import { documentExtractionInstructions } from "./document-extraction-instructions.ts";
import { ExtractionFailed } from "./extraction-failed.ts";
import type { Extraction, ExtractionInput } from "./file-extractor.ts";

const extractionTimeout = Duration.minutes(3);

const extractionRetries = 2;

const unknownUsage: Usage = {
  inputTokens: undefined,
  outputTokens: undefined,
  cachedInputTokens: undefined,
  costUsd: undefined,
};

const completeFinishReasons: ReadonlySet<string> = new Set(["stop", "length"]);

export const documentExtractionOf = (
  { model, prices }: ResolvedRoute,
  { bytes, mediaType }: ExtractionInput
): Effect.Effect<Extraction, ExtractionFailed> => {
  const { modelId } = model;
  const failedWith = (usage: Usage) => (cause: unknown) =>
    new ExtractionFailed({ modelId, usage, cause });
  return Effect.tryPromise((abortSignal) =>
    generateText({
      model,
      instructions: documentExtractionInstructions,
      messages: [
        {
          role: "user",
          content: [{ type: "file", data: bytes, mediaType }],
        },
      ],
      maxRetries: extractionRetries,
      abortSignal,
    })
  ).pipe(
    Effect.timeout(extractionTimeout),
    Effect.mapError(failedWith(unknownUsage)),
    Effect.flatMap(({ text, finishReason, totalUsage }) => {
      const usage: Usage = {
        inputTokens: totalUsage.inputTokens,
        outputTokens: totalUsage.outputTokens,
        cachedInputTokens: totalUsage.inputTokenDetails.cacheReadTokens,
        costUsd: costUsdOf(prices, totalUsage),
      };
      return completeFinishReasons.has(finishReason)
        ? Effect.succeed({
            text: text.trim(),
            reachedOutputLimit: finishReason === "length",
            modelId,
            usage,
          })
        : Effect.fail(failedWith(usage)(finishReason));
    })
  );
};
