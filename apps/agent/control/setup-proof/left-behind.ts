import { Data } from "effect";

export class LeftBehind extends Data.TaggedError("LeftBehind")<{
  readonly message: string;
}> {}
