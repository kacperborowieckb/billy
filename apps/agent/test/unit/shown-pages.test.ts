import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { shownPagesOf } from "../../src/browser-task/shown-pages.ts";
import type { BrowserLook } from "../../src/browser/browser-look.ts";

const look: BrowserLook = {
  url: "https://site.test/flats/1",
  title: "Flat",
  text: "Photos of the flat",
  settledText: "Photos of the flat",
  parts: [],
  elements: [],
};

const page = {
  url: look.url,
  screenshot: Uint8Array.of(1, 2),
  comment: "The kitchen",
};

describe(shownPagesOf, () => {
  it("takes a new photo on a page with the same text, and refuses the same view at another address", async () => {
    const shown = shownPagesOf(() => Effect.succeed(true));
    await Effect.runPromise(shown.show(look, page));

    expect(shown.takes(look, page)).toBe(false);
    expect(
      shown.takes(look, { ...page, screenshot: Uint8Array.of(1, 3) })
    ).toBe(true);
    expect(
      shown.takes(look, { ...page, url: "https://site.test/flats/2" })
    ).toBe(false);
  });

  it("does not count a picture that was not kept", async () => {
    const shown = shownPagesOf(() => Effect.succeed(false));

    expect(await Effect.runPromise(shown.show(look, page))).toBe(false);
    expect(shown.lines).toEqual([]);
    expect(shown.takes(look, page)).toBe(true);
  });
});
