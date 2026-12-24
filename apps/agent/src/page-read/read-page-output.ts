import { markUntrustedContent } from "../notes/note.ts";
import type { ReadPage } from "./page-reader.ts";
import { shownPageTextOf } from "./shown-page-text.ts";
import type { ShownPageRequest } from "./shown-page-text.ts";

export const isEmptyPage = ({ markdown }: Pick<ReadPage, "markdown">) =>
  markdown.trim() === "";

export const readPageOutputOf = (
  { markdown, finalUrl }: ReadPage,
  request: ShownPageRequest
) => {
  const { excerpts, ...shown } = shownPageTextOf(markdown, request);
  return {
    url: markUntrustedContent(finalUrl),
    ...shown,
    markdown: markUntrustedContent(shown.markdown),
    ...(excerpts === undefined
      ? {}
      : { excerpts: markUntrustedContent(excerpts) }),
  };
};

export type ReadPageOutput = ReturnType<typeof readPageOutputOf>;
