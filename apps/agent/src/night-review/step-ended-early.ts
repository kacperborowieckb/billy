import { Data } from "effect";

export class StepEndedEarly extends Data.TaggedError("StepEndedEarly")<{
  readonly result: "cost_budget" | "cost_limit" | "stopped";
}> {}
