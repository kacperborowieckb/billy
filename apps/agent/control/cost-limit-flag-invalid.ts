import { Data } from "effect";

export class CostLimitFlagInvalid extends Data.TaggedError(
  "CostLimitFlagInvalid"
)<{ readonly message: string }> {}
