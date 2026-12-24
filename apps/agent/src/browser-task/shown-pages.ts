import { Effect } from "effect";

import type { BrowserLook, PagePicture } from "../browser/browser-look.ts";

export interface ShownPage extends PagePicture {
  readonly comment: string;
}

export type ShowPage = (page: ShownPage) => Effect.Effect<void>;

interface ShownView {
  readonly view: string;
  readonly screenshot: Uint8Array;
}

const viewOf = ({ text, elements }: BrowserLook) =>
  JSON.stringify([text, elements]);

const hasSameBytes = (one: Uint8Array, other: Uint8Array) =>
  one.length === other.length &&
  one.every((byte, index) => byte === other[index]);

export const shownPagesOf = (showPage: ShowPage | undefined) => {
  const views: ShownView[] = [];
  const lines: string[] = [];

  const takes = (look: BrowserLook, page: PagePicture) =>
    showPage !== undefined &&
    !views.some(
      ({ view, screenshot }) =>
        view === viewOf(look) && hasSameBytes(screenshot, page.screenshot)
    );

  const show = Effect.fnUntraced(function* show(
    look: BrowserLook,
    page: ShownPage
  ) {
    if (showPage === undefined) {
      return;
    }
    yield* showPage(page);
    views.push({ view: viewOf(look), screenshot: page.screenshot });
    lines.push(`${page.url} - ${page.comment}`);
  });

  return { isOn: showPage !== undefined, lines, takes, show };
};

export type ShownPages = ReturnType<typeof shownPagesOf>;
