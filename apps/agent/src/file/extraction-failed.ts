import { Data } from "effect";

import type { Usage } from "../model-gateway/usage-ledger.ts";

export class ExtractionFailed extends Data.TaggedError("ExtractionFailed")<{
  readonly modelId: string;
  readonly usage: Usage;
  readonly cause: unknown;
}> {}
