import { Data } from "effect";

export type StyleWriterFailure =
  | "model_failed"
  | "invalid_answer"
  | "timed_out";

export class StyleWriterFailed extends Data.TaggedError("StyleWriterFailed")<{
  readonly failure: StyleWriterFailure;
}> {}
