import { Data } from "effect";

export class CloudflareLoginFailed extends Data.TaggedError(
  "CloudflareLoginFailed"
)<{ readonly message: string }> {}
