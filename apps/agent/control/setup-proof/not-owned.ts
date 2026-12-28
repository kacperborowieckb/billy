import { Data } from "effect";

export class NotOwned extends Data.TaggedError("NotOwned")<{
  readonly message: string;
}> {}
