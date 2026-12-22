import { Data } from "effect";

export const browserFailureReasons = [
  "engine_unavailable",
  "rate_limited",
  "connection_dropped",
  "timed_out",
  "page_unreachable",
  "element_not_found",
  "element_not_usable",
  "no_earlier_page",
  "command_refused",
  "excluded_site",
] as const;

export type BrowserFailureReason = (typeof browserFailureReasons)[number];

export class BrowserFailed extends Data.TaggedError("BrowserFailed")<{
  readonly reason: BrowserFailureReason;
  readonly detail: string;
  readonly url?: string;
}> {
  override get message() {
    return `${this.reason}: ${this.detail}`;
  }
}

const detailOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export const browserFailedOf = (
  error: unknown,
  otherwise: BrowserFailureReason
) =>
  error instanceof BrowserFailed
    ? error
    : new BrowserFailed({ reason: otherwise, detail: detailOf(error) });
