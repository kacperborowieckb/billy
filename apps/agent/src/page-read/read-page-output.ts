import { markUntrustedContent } from "../notes/note.ts";
import type { ReadPage } from "./page-reader.ts";

export const isEmptyPage = ({ markdown }: Pick<ReadPage, "markdown">) =>
  markdown.trim() === "";

export const readPageOutputOf = (
  { markdown, finalUrl }: ReadPage,
  maxCharacters: number
) => ({
  url: markUntrustedContent(finalUrl),
  markdown: markUntrustedContent(markdown.slice(0, maxCharacters)),
  truncated: markdown.length > maxCharacters,
  characterCount: markdown.length,
});

export type ReadPageOutput = ReturnType<typeof readPageOutputOf>;
