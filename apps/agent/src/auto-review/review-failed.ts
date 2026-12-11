import { Data } from "effect";

import type { FailedModelCall } from "../model-gateway/model-error-kind.ts";

export class ReviewFailed extends Data.TaggedError("ReviewFailed")<{
  readonly cause: "model_failed" | "invalid_answer" | "timed_out";
  readonly modelCall?: FailedModelCall;
}> {}
