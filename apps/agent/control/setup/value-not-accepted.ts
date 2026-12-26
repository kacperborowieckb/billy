import { Data } from "effect";

export class ValueNotAccepted extends Data.TaggedError("ValueNotAccepted")<{
  readonly message: string;
}> {}
