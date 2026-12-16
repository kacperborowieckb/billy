import { isPageWatchRead } from "../trigger/trigger-read.ts";
import type { StoredTrigger } from "../trigger/triggers.ts";
import type { SuggestedWatch } from "./suggested-watch-input.ts";

const comparedPageOf = (url: string) => {
  const page = URL.parse(url);
  if (page === null) {
    return url;
  }
  page.hash = "";
  return page.href.replace(/\/$/u, "");
};

const comparedLabelOf = (label: string) => label.trim().toLowerCase();

export const isWatchedAlready = (
  watches: readonly StoredTrigger[],
  { label, url }: Pick<SuggestedWatch, "label" | "url">
) =>
  watches.some(
    (watch) =>
      comparedLabelOf(watch.label) === comparedLabelOf(label) ||
      (watch.read !== undefined &&
        isPageWatchRead(watch.read) &&
        comparedPageOf(watch.read.url) === comparedPageOf(url))
  );
