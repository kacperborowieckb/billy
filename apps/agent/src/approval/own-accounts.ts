import {
  pageConnectionKind,
  withoutPageHost,
} from "../page-read/page-read-names.ts";
import { webSearchDestination } from "../web-search/web-search-names.ts";

export const isOwnAccount = (destination: string) =>
  destination !== webSearchDestination &&
  withoutPageHost(destination) !== pageConnectionKind;
