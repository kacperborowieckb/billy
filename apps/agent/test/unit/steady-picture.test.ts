import { describe, expect, it } from "vitest";

import { steadyPictureOf } from "../../src/browser/steady-picture.ts";

const pagesInOrder = (ids: readonly number[]) => {
  const waiting = [...ids];
  let taken = 0;
  return {
    page: () => {
      const id = waiting.shift() ?? 0;
      return Promise.resolve({ id, url: `https://site.test/${id}` });
    },
    screenshot: () => {
      taken += 1;
      return Promise.resolve(Uint8Array.of(taken));
    },
  };
};

describe(steadyPictureOf, () => {
  it("takes a new picture when the page changed during the first one", async () => {
    expect(await steadyPictureOf(pagesInOrder([1, 2, 2, 2]))).toStrictEqual({
      url: "https://site.test/2",
      screenshot: Uint8Array.of(2),
    });
  });

  it("gives no picture when the page changes each time", async () => {
    await expect(steadyPictureOf(pagesInOrder([1, 2, 2, 3]))).rejects.toThrow(
      "the page changed while the picture was taken"
    );
  });
});
