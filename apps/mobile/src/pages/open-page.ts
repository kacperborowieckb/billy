import type {
  BillyPageSummary,
  LastPageValues,
  PageSource,
} from "@repo/contracts/billy-page";

import type { PageAsk, PageCache, RevisionAtRead } from "./page-cache";
import type { PageRequests } from "./page-requests";
import { withoutUpdateState } from "./page-update.ts";

export type PageView =
  | { readonly kind: "opening" }
  | { readonly kind: "shown"; readonly page: LastPageValues }
  | { readonly kind: "gone" }
  | { readonly kind: "notAllowed" }
  | { readonly kind: "notOpened" };

export type PageListView =
  | { readonly kind: "opening" }
  | {
      readonly kind: "shown";
      readonly pages: readonly BillyPageSummary[];
      readonly isLastKnown: boolean;
    }
  | { readonly kind: "notAllowed" }
  | { readonly kind: "notOpened" };

export interface PageReading<View> {
  readonly requests: PageRequests;
  readonly cache: PageCache;
  readonly revision: RevisionAtRead;
  readonly show: (view: View) => void;
}

const noAnswerProblem = "Billy did not answer. This is the last value.";

const notReadProblem = "I could not read the current value.";

const withSources = (
  page: LastPageValues,
  sources: LastPageValues["drawing"]["sources"]
): LastPageValues => ({
  ...page,
  drawing: {
    ...page.drawing,
    sources: { ...page.drawing.sources, ...sources },
  },
});

const withProblemOnEachSource = (page: LastPageValues, problem: string) =>
  withSources(
    page,
    Object.fromEntries(
      Object.entries(page.drawing.sources).map(([name, source]) => [
        name,
        { ...source, problem },
      ])
    )
  );

const readCurrentSources = async (
  last: LastPageValues,
  { requests, cache, show }: PageReading<PageView>,
  ask: PageAsk
) => {
  let shown = last;
  let kept = last;
  const showSource = (name: string, source: PageSource) => {
    shown = withSources(shown, { [name]: source });
    show({ kind: "shown", page: shown });
  };
  await Promise.all(
    Object.entries(last.drawing.sources).map(async ([name, lastSource]) => {
      const answer = await requests.currentSource({
        pageId: last.pageId,
        version: last.version,
        source: name,
      });
      if (answer.kind === "done") {
        kept = withSources(kept, { [name]: answer.value.source });
        showSource(name, answer.value.source);
        return;
      }
      showSource(name, { ...lastSource, problem: notReadProblem });
    })
  );
  cache.keepPage(kept, ask);
};

export const refreshPage = async (
  pageId: string,
  known: LastPageValues | null,
  reading: PageReading<PageView>
) => {
  const { requests, cache, revision, show } = reading;
  const ask = { revision, order: cache.nextOrder() };
  const last = await requests.lastValues(pageId);
  switch (last.kind) {
    case "done": {
      show({ kind: "shown", page: last.value });
      cache.keepPage(last.value, ask);
      await readCurrentSources(last.value, reading, ask);
      break;
    }
    case "gone": {
      cache.dropPage(pageId, ask.order);
      show(last);
      break;
    }
    case "notAllowed": {
      show(last);
      break;
    }
    case "noAnswer": {
      show(
        known === null
          ? { kind: "notOpened" }
          : {
              kind: "shown",
              page: withProblemOnEachSource(
                withoutUpdateState(known),
                noAnswerProblem
              ),
            }
      );
      break;
    }
    default: {
      return last satisfies never;
    }
  }
};

export const openPage = async (
  pageId: string,
  reading: PageReading<PageView>
) => {
  const known = await reading.cache.readPage(pageId);
  if (known !== null) {
    reading.show({ kind: "shown", page: known });
  }
  await refreshPage(pageId, known, reading);
};

export const openPageList = async ({
  requests,
  cache,
  revision,
  show,
}: PageReading<PageListView>) => {
  const known = await cache.readList();
  if (known !== null) {
    show({ kind: "shown", pages: known.pages, isLastKnown: false });
  }
  const ask = { revision, order: cache.nextOrder() };
  const answer = await requests.list();
  if (answer.kind === "done") {
    cache.keepList(answer.value, ask);
    show({ kind: "shown", pages: answer.value.pages, isLastKnown: false });
    return;
  }
  if (answer.kind === "notAllowed") {
    show(answer);
    return;
  }
  show(
    known === null
      ? { kind: "notOpened" }
      : { kind: "shown", pages: known.pages, isLastKnown: true }
  );
};
