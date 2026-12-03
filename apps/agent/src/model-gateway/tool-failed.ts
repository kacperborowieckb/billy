import { Data } from "effect";

export class ToolFailed extends Data.TaggedError("ToolFailed")<{
  readonly message: string;
  readonly reasonForOwner?: string;
  readonly unconfirmed?: true;
}> {}

export const unexpectedToolFailureMessage = "The tool failed unexpectedly";
