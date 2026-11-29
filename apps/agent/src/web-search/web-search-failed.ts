import { Data } from "effect";

import type { WebSearchFailureReason } from "../personal-agent/storage-values.ts";

export class WebSearchFailed extends Data.TaggedError("WebSearchFailed")<{
  readonly reason: WebSearchFailureReason;
}> {}
