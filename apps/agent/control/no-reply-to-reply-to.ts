import { Data } from "effect";

export class NoReplyToReplyTo extends Data.TaggedError("NoReplyToReplyTo")<{
  readonly message: string;
}> {}
