import { Data } from "effect";

export class PageRefused extends Data.TaggedError("PageRefused")<{
  readonly reason: string;
}> {}

export const refused = (reason: string) => new PageRefused({ reason });
