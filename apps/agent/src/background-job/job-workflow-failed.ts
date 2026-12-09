import { Data } from "effect";

export class JobWorkflowFailed extends Data.TaggedError("JobWorkflowFailed")<{
  readonly action: "start" | "delete";
  readonly cause: unknown;
}> {}
