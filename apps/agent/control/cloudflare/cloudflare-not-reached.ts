import { Data } from "effect";

export class CloudflareNotReached extends Data.TaggedError(
  "CloudflareNotReached"
)<{ readonly message: string }> {}
