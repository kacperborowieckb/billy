import { Data } from "effect";

export class ChatTargetIncomplete extends Data.TaggedError(
  "ChatTargetIncomplete"
)<{ readonly message: string }> {}
