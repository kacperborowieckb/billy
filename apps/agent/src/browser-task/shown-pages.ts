import { Effect } from "effect";

import type { BrowserLook, PagePicture } from "../browser/browser-look.ts";

export interface ShownPage extends PagePicture {
  readonly comment: string;
}

export type ShowPage = (page: ShownPage) => Effect.Effect<void>;

const viewOf = ({ text, elements }: BrowserLook) =>
  JSON.stringify([text, elements]);

export const shownPagesOf = (showPage: ShowPage | undefined) => {
  const views = new Set<string>();
  const lines: string[] = [];

  const takes = (look: BrowserLook) =>
    showPage !== undefined && !views.has(viewOf(look));

  const show = Effect.fnUntraced(function* show(
    look: BrowserLook,
    page: ShownPage
  ) {
    if (showPage === undefined) {
      return;
    }
    yield* showPage(page);
    views.add(viewOf(look));
    lines.push(`${page.url} - ${page.comment}`);
  });

  return { isOn: showPage !== undefined, lines, takes, show };
};

export type ShownPages = ReturnType<typeof shownPagesOf>;
