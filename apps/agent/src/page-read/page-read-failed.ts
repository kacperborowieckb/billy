import { Data } from "effect";

import type { PageReadFailureReason } from "../personal-agent/storage-values.ts";

export class PageReadFailed extends Data.TaggedError("PageReadFailed")<{
  readonly reason: PageReadFailureReason;
  readonly browserMillis?: number;
}> {}
