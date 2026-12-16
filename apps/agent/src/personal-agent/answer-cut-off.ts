import { Data } from "effect";

export class AnswerCutOff extends Data.TaggedError("AnswerCutOff")<
  Record<never, never>
> {}
