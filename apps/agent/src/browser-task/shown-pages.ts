import { Effect } from "effect";

import type { BrowserLook, PagePicture } from "../browser/browser-look.ts";
import type { LookOnlySession } from "./look-only-session.ts";

export interface ShownPage extends PagePicture {
  readonly comment: string;
}

export type ShowPage = (page: ShownPage) => Effect.Effect<boolean>;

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
    if (showPage === undefined || !(yield* showPage(page))) {
      return false;
    }
    views.push({ view: viewOf(look), screenshot: page.screenshot });
    lines.push(`${page.url} - ${page.comment}`);
    return true;
  });

  return { isOn: showPage !== undefined, lines, takes, show };
};

export type ShownPages = ReturnType<typeof shownPagesOf>;

const alreadyShownNote =
  "show - not needed: the person already has a picture of this page as it is now.";

export const notKeptNote = "show - failed: the picture was not kept.";

interface PageToShow {
  readonly shown: ShownPages;
  readonly look: BrowserLook | undefined;
  readonly session: LookOnlySession;
  readonly history: string[];
}

export const showPageNow = Effect.fnUntraced(function* showPageNow(
  { shown, look, session, history }: PageToShow,
  comment: string
) {
  if (look === undefined || !shown.isOn) {
    return;
  }
  const picture = yield* session.picture;
  if (!shown.takes(look, picture)) {
    history.push(alreadyShownNote);
    return;
  }
  if (!(yield* shown.show(look, { ...picture, comment }))) {
    history.push(notKeptNote);
  }
});
