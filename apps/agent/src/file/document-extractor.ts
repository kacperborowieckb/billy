import { generateText } from "ai";
import type { UserModelMessage } from "ai";
import { Cause, Clock, Duration, Effect, Exit } from "effect";

import type {
  KeepModelCall,
  SentModelCall,
} from "../model-gateway/model-call-keeper.ts";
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

const documentMessagesOf = ({
  bytes,
  mediaType,
}: ExtractionInput): readonly UserModelMessage[] => [
  { role: "user", content: [{ type: "file", data: bytes, mediaType }] },
];

const documentExtractionOf = (
  { model, prices }: ResolvedRoute,
  input: ExtractionInput
): Effect.Effect<Extraction, ExtractionFailed> => {
  const { modelId } = model;
  const failedWith = (usage: Usage) => (cause: unknown) =>
    new ExtractionFailed({ modelId, usage, cause });
  return Effect.tryPromise((abortSignal) =>
    generateText({
      model,
      instructions: documentExtractionInstructions,
      messages: [...documentMessagesOf(input)],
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

const callEndOf = (
  exit: Exit.Exit<Extraction, ExtractionFailed>,
  startedAtMillis: number
): Pick<SentModelCall, "end" | "steps"> => {
  if (Exit.isFailure(exit)) {
    return {
      end: Cause.hasInterruptsOnly(exit.cause) ? "stopped" : "failed",
      steps: [],
    };
  }
  const { text, usage } = exit.value;
  return {
    end: "answered",
    steps: [
      {
        usage,
        calledAtMillis: startedAtMillis,
        toolCalls: [],
        responseMessages: [
          { role: "assistant", content: [{ type: "text", text }] },
        ],
      },
    ],
  };
};

export const keptDocumentExtractionOf = Effect.fnUntraced(
  function* keptDocumentExtractionOf(
    route: ResolvedRoute,
    input: ExtractionInput,
    keepModelCall: KeepModelCall
  ) {
    const startedAtMillis = yield* Clock.currentTimeMillis;
    return yield* documentExtractionOf(route, input).pipe(
      Effect.onExit(
        Effect.fnUntraced(function* keepExtraction(exit) {
          yield* keepModelCall({
            task: "file_extract",
            eventId: input.eventId,
            system: documentExtractionInstructions,
            messages: documentMessagesOf(input),
            toolDefinitions: [],
            modelId: route.model.modelId,
            reasoningEffort: route.reasoningEffort,
            startedAtMillis,
            endedAtMillis: yield* Clock.currentTimeMillis,
            ...callEndOf(exit, startedAtMillis),
          });
        })
      )
    );
  }
);
