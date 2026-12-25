import type { BillyPageSummary } from "@repo/contracts/billy-page";
import { withMostWords } from "@repo/contracts/word-search";

export const progressName = "Progress";

const isBillyPage = (
  page: BillyPageSummary | { readonly name: string }
): page is BillyPageSummary => "pageId" in page;

export const foundPages = (
  pages: readonly BillyPageSummary[],
  search: string
) => {
  const found = withMostWords([{ name: progressName }, ...pages], search);
  const foundBillyPages = found.filter(isBillyPage);
  return {
    pages: foundBillyPages,
    hasProgress: found.length > foundBillyPages.length,
  };
};
