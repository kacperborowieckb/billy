import { Data } from "effect";

export class SetupFailed extends Data.TaggedError("SetupFailed")<{
  readonly message: string;
}> {}
