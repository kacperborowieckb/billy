import { describe, expect, it } from "vitest";

import { urlsInText } from "../../src/approval/found-urls.ts";
import { withImagesAsAltText } from "../../src/page-read/short-markdown.ts";
import {
  excerptSeparator,
  shownPageTextOf,
} from "../../src/page-read/shown-page-text.ts";

describe("the Markdown without image markup", () => {
  it.each([
    ["![A lamp](https://img.example/a.png)", "A lamp"],
    ['![A [big] lamp](/a_(1).png "The (lamp)")', "A [big] lamp"],
    [
      "[![Lamp](data:image/png;base64,AAAA) 799 PLN](/lamp)",
      "[Lamp 799 PLN](/lamp)",
    ],
    ["[![](https://img.example/a.png)](/lamp)", "[](/lamp)"],
    ["![a](<https://img.example/a b.png>) b", "a b"],
    [
      "Wow![1] and [text](https://a.example/x)",
      "Wow![1] and [text](https://a.example/x)",
    ],
  ])("writes %s as %s", (markdown, short) => {
    expect(withImagesAsAltText(markdown)).toBe(short);
  });

  it("removes an image of two million characters", () => {
    const image = `![Lamp](data:image/png;base64,${"A".repeat(2_000_000)})`;

    expect(withImagesAsAltText(`${image} 799 PLN`)).toBe("Lamp 799 PLN");
  });

  it.each(["![", "![](", "![](<", '![](a "', "![a[", String.raw`![\[`])(
    "reads a page that repeats %s in linear time",
    (opening) => {
      const page = opening.repeat(100_000);

      expect(withImagesAsAltText(page)).toBe(page);
    },
    2000
  );
});

const filler = (characters: number) => "word ".repeat(characters / 5);

const shownLengthOf = ({
  markdown,
  excerpts = "",
}: ReturnType<typeof shownPageTextOf>) => markdown.length + excerpts.length;

describe("the text of a long page that the model sees", () => {
  it("is the whole page when it fits in the cap, also with find", () => {
    expect(
      shownPageTextOf("Price: 7", { maxCharacters: 8, find: ["price"] })
    ).toEqual({ markdown: "Price: 7", truncated: false, characterCount: 8 });
  });

  it("never ends the first part inside a URL", () => {
    const { markdown } = shownPageTextOf(
      "See https://shop.example/lamp?id=1234 now",
      { maxCharacters: 30 }
    );

    expect(markdown).toBe("See ");
  });

  it("has the text around each match after the first part, in the cap", () => {
    const page = `${filler(3000)}Lamp 799 PLN ${filler(3000)}Delivery  Cost 20 PLN ${filler(3000)}`;
    const shown = shownPageTextOf(page, {
      maxCharacters: 1000,
      find: ["799 pln", "delivery cost"],
    });

    expect(shown.markdown).toBe(page.slice(0, 500));
    expect(shown.excerpts?.split(excerptSeparator)).toEqual([
      expect.stringContaining("Lamp 799 PLN"),
      expect.stringContaining("Delivery  Cost 20 PLN"),
    ]);
    expect(shown.matchesNotShown).toBe(0);
    expect(shownLengthOf(shown)).toBeLessThanOrEqual(1000);
  });

  it("holds only whole URLs in its excerpts", () => {
    const urls = Array.from(
      { length: 60 },
      (_, index) =>
        `https://shop.example/item/${"a".repeat(index)}?q=lamp${index}`
    );
    const page = `${filler(1000)}${urls.join(" and ")} ${filler(1000)}`;

    for (const word of ["lamp", "shop", "item/aaa", "https"]) {
      const { excerpts = "" } = shownPageTextOf(page, {
        maxCharacters: 1600,
        find: [word],
      });
      const shownUrls = urlsInText(excerpts);
      expect(shownUrls.length).toBeGreaterThan(0);
      expect(urls).toEqual(expect.arrayContaining([...shownUrls]));
    }
  });

  it("counts the matches that do not fit in the cap", () => {
    const page = `${filler(1000)}${"price ".repeat(1000)}`;
    const shown = shownPageTextOf(page, {
      maxCharacters: 500,
      find: ["price"],
    });
    const shownMatches = shown.excerpts?.match(/price/gu)?.length ?? 0;

    expect(shownMatches).toBeGreaterThan(0);
    expect(shown.matchesNotShown).toBe(1000 - shownMatches);
    expect(shownLengthOf(shown)).toBeLessThanOrEqual(500);
  });

  it("has an empty excerpt when no word is in the rest of the page", () => {
    expect(
      shownPageTextOf(filler(1000), { maxCharacters: 500, find: ["(price"] })
    ).toMatchObject({ excerpts: "", matchesNotShown: 0 });
  });

  it("reads a page of one word with many matches in linear time", () => {
    const shown = shownPageTextOf("price".repeat(200_000), {
      maxCharacters: 20_000,
      find: ["price"],
    });

    expect(shown).toMatchObject({ excerpts: "", matchesNotShown: 198_000 });
  }, 2000);
});
