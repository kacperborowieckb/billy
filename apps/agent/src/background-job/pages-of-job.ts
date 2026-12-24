import { Effect, Option } from "effect";

import { billyPagesToolName } from "../billy-page/billy-page-values.ts";
import { BillyPages } from "../billy-page/billy-pages.ts";
import type { PageResearch } from "../billy-page/page-research.ts";
import { BackgroundJobs } from "./background-jobs.ts";

export const madePagesOf = (jobId: string) =>
  BillyPages.pipe(Effect.flatMap((pages) => pages.cardRequestsOf(jobId)));

const updatedPageOf = (jobId: string) =>
  BackgroundJobs.pipe(
    Effect.flatMap((jobs) => jobs.byId(jobId)),
    Effect.map(Option.flatMapNullishOr(({ pageUpdate }) => pageUpdate))
  );

export const pagesToSendOf = Effect.fnUntraced(function* pagesToSendOf(
  jobId: string
) {
  const updated = Option.toArray(yield* updatedPageOf(jobId));
  return [
    ...new Set([
      ...updated.map(({ pageId }) => pageId),
      ...(yield* madePagesOf(jobId)),
    ]),
  ];
});

export const pageHasNoNewResultRefusal = `The page has no new result yet. Give it with ${billyPagesToolName}, op update, before you finish. When you found no result, call this tool again: the page then keeps its old result, and your words must say so.`;

export const refusalWithoutNewResult = (
  jobs: Pick<BackgroundJobs["Service"], "byId">,
  { jobId, updates }: PageResearch
) => {
  let isReminded = false;
  return Effect.gen(function* refusalWithoutNewResultEffect() {
    if (updates === undefined || isReminded) {
      return Option.none<string>();
    }
    const job = yield* jobs.byId(jobId);
    if (Option.exists(job, ({ pageUpdate }) => pageUpdate !== null)) {
      return Option.none<string>();
    }
    isReminded = true;
    return Option.some(pageHasNoNewResultRefusal);
  });
};
