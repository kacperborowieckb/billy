import { Effect } from "effect";

import {
  copyFailedText,
  copyPage,
  PageNotCopied,
  pageChangedText,
} from "./copy-page.ts";
import type { CopyPageServices, CopyRequest } from "./copy-page.ts";
import type { MakePageServices } from "./make-page.ts";
import { isResearch } from "./page-source.ts";
import type { PageValue } from "./page-value.ts";
import { readPageSource } from "./read-page-source.ts";

export type CurrentCopyRequest = Pick<CopyRequest, "eventId" | "form" | "page">;

const copyServicesOf = ({
  pages,
  files,
  pictures,
  sources,
  recordToolCost,
  behavior,
}: MakePageServices): CopyPageServices => ({
  pages,
  files,
  pictures,
  ownerTimeZone: sources.ownerTimeZone,
  reachedCostLimit: sources.reachedCostLimit,
  recordToolCost,
  behavior,
});

export const copyCurrentPage = Effect.fnUntraced(function* copyCurrentPage(
  services: MakePageServices,
  { page, form, eventId }: CurrentCopyRequest
) {
  const reads = yield* Effect.forEach(
    page.sources.filter((source) => !isResearch(source)),
    (source) =>
      Effect.map(
        readPageSource(services.sources, source, eventId),
        (read) => [source.name, read] as const
      ),
    { concurrency: "unbounded" }
  ).pipe(
    Effect.catch((error) =>
      Effect.andThen(
        Effect.logError("The sources of a page copy were not read", error),
        new PageNotCopied({ ownerText: copyFailedText })
      )
    )
  );
  const problems: Record<string, string> = {};
  for (const [source, read] of reads) {
    if (read._tag === "NotRead") {
      problems[source] = read.problem;
    } else {
      const { _tag: _read, ...current } = read;
      const value: PageValue = { source, ...current, ownAccounts: [] };
      if (!(yield* services.pages.keepValue(page, value))) {
        return yield* new PageNotCopied({ ownerText: pageChangedText });
      }
    }
  }
  return yield* copyPage(copyServicesOf(services), {
    page,
    values: yield* services.pages.lastValuesOf(page),
    problems,
    form,
    eventId,
  });
});
