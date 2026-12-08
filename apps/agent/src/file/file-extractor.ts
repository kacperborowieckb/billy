import { Context } from "effect";
import type { Effect } from "effect";

import type { ExtractionFailed } from "./extraction-failed.ts";

export interface ExtractionInput {
  readonly bytes: Uint8Array;
  readonly mediaType: string;
  readonly durationSeconds: number | null;
}

export interface Extraction {
  readonly text: string;
  readonly modelId: string;
  readonly costUsd: number;
}

export class FileExtractor extends Context.Service<
  FileExtractor,
  {
    readonly extract: (
      input: ExtractionInput
    ) => Effect.Effect<Extraction, ExtractionFailed>;
  }
>()("FileExtractor") {}
