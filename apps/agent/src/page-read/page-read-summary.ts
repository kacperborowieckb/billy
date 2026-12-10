import { withVisibleCharacters } from "../approval/visible-characters.ts";
import { pageHostOf } from "./page-url.ts";

export const pageReadSummaryOf = (url: string) =>
  `Read ${withVisibleCharacters(pageHostOf(url))}: ${withVisibleCharacters(url)}`;

const summaryPattern = /(?<opening>Read \S+: )https?:\/\/\S+/giu;

export const withoutUrlsOfSummaries = (text: string, replacement: string) =>
  text.replaceAll(summaryPattern, `$<opening>${replacement}`);
