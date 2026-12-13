import { Data } from "effect";

export class StepEndedEarly extends Data.TaggedError("StepEndedEarly")<{
  readonly result: "cost_limit" | "stopped";
}> {}
