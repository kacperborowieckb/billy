import { Data } from "effect";

export type PageNotDrawnReason =
  | "binding_unavailable"
  | "request_failed"
  | "invalid_response"
  | "timed_out";

export class PageNotDrawn extends Data.TaggedError("PageNotDrawn")<{
  readonly reason: PageNotDrawnReason;
  readonly browserMillis: number;
}> {}
