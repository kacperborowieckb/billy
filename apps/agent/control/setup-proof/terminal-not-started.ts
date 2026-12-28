import { Data } from "effect";

export class TerminalNotStarted extends Data.TaggedError("TerminalNotStarted")<{
  readonly message: string;
}> {}
