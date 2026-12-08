import { Data } from "effect";

export class ExtractionFailed extends Data.TaggedError("ExtractionFailed")<{
  readonly modelId: string;
  readonly costUsd: number;
  readonly cause: unknown;
}> {}
