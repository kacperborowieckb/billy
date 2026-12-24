import type { PageProblem, PageSources } from "./page-drawing.ts";

export type LivePageEvent =
  | { readonly _tag: "PageDrawn"; readonly problems: readonly PageProblem[] }
  | { readonly _tag: "OpenLink"; readonly url: string };

export interface ShowSources {
  readonly _tag: "ShowSources";
  readonly sources: PageSources;
}

export const livePageEventName = "billy-page";

export interface LivePage {
  readonly showSources: (sources: PageSources) => void;
}

declare global {
  interface Window {
    billyPage: LivePage;
  }
}
