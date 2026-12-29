import { Context, Effect, Layer } from "effect";

import { ModelCallKeeper } from "../model-gateway/model-call-keeper.ts";
import { ModelProvider } from "../model-gateway/model-provider.ts";
import type { Usage } from "../model-gateway/usage-ledger.ts";
import { keptDocumentExtractionOf } from "./document-extractor.ts";
import type { ExtractionFailed } from "./extraction-failed.ts";
import type { ReceivedFileKind } from "./file.ts";
import { transcriptionOf } from "./voice-extractor.ts";
import type { Transcribe } from "./voice-extractor.ts";

export interface ExtractionInput {
  readonly eventId: string;
  readonly kind: ReceivedFileKind;
  readonly bytes: Uint8Array;
  readonly mediaType: string;
  readonly durationSeconds: number | null;
}

export interface Extraction {
  readonly text: string;
  readonly reachedOutputLimit: boolean;
  readonly modelId: string;
  readonly usage: Usage;
}

export class FileExtractor extends Context.Service<
  FileExtractor,
  {
    readonly extract: (
      input: ExtractionInput
    ) => Effect.Effect<Extraction, ExtractionFailed>;
  }
>()("FileExtractor") {
  static readonly layer = (transcribe: Transcribe) =>
    Layer.effect(
      FileExtractor,
      Effect.gen(function* fileExtractorEffect() {
        const provider = yield* ModelProvider;
        const keepModelCall = yield* ModelCallKeeper;
        return {
          extract: (input: ExtractionInput) =>
            input.kind === "voice"
              ? transcriptionOf(transcribe, input)
              : keptDocumentExtractionOf(
                  provider.route("file_extract"),
                  input,
                  keepModelCall
                ),
        };
      })
    );
}
