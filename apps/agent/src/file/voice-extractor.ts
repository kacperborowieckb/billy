import { Duration, Effect, Layer, Schema } from "effect";

import { ExtractionFailed } from "./extraction-failed.ts";
import { FileExtractor } from "./file-extractor.ts";
import type { ExtractionInput } from "./file-extractor.ts";

export const voiceModelId = "@cf/openai/whisper-large-v3-turbo";

const usdPerAudioMinute = 0.000513;

const secondsPerMinute = 60;

const transcriptionTimeout = Duration.minutes(2);

const TranscriptionSchema = Schema.Struct({
  text: Schema.String,
  transcription_info: Schema.optionalKey(
    Schema.Struct({ duration: Schema.optionalKey(Schema.Number) })
  ),
});

const decodeTranscription = Schema.decodeUnknownEffect(TranscriptionSchema);

const bytesPerChunk = 32_768;

const base64Of = (bytes: Uint8Array) => {
  const chunks: string[] = [];
  for (let start = 0; start < bytes.length; start += bytesPerChunk) {
    chunks.push(
      String.fromCodePoint(...bytes.subarray(start, start + bytesPerChunk))
    );
  }
  return btoa(chunks.join(""));
};

export const voiceCostUsd = (durationSeconds: number) =>
  (durationSeconds / secondsPerMinute) * usdPerAudioMinute;

export type Transcribe = (audioBase64: string) => Promise<unknown>;

const transcriptionOf = (
  transcribe: Transcribe,
  { bytes, durationSeconds }: ExtractionInput
) => {
  const billedSeconds = durationSeconds ?? 0;
  return Effect.tryPromise(() => transcribe(base64Of(bytes))).pipe(
    Effect.flatMap(decodeTranscription),
    Effect.timeout(transcriptionTimeout),
    Effect.map(({ text, transcription_info: info }) => ({
      text: text.trim(),
      modelId: voiceModelId,
      costUsd: voiceCostUsd(info?.duration ?? billedSeconds),
    })),
    Effect.mapError(
      (cause) =>
        new ExtractionFailed({
          modelId: voiceModelId,
          costUsd: voiceCostUsd(billedSeconds),
          cause,
        })
    )
  );
};

export const voiceExtractorLayer = (transcribe: Transcribe) =>
  Layer.succeed(FileExtractor, {
    extract: (input) => transcriptionOf(transcribe, input),
  });

export const workersAiTranscribe =
  (ai: () => Ai): Transcribe =>
  (audioBase64) =>
    ai().run(voiceModelId, { audio: audioBase64 });
